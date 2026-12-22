import { uuid } from '../platform'
import type { Backend, KV } from './backend'
import { CLEARED, SCHEMA, isRec, isResult, isVoid, monthOf, newer, type Payloads, type Rec, type RecType } from './types'

/** Step N turns records of version N into version N+1. A backup is made before the first step. */
export const MIGRATIONS: Record<number, (records: Rec[]) => Rec[]> = {}

export class NewerDataError extends Error {}

const DIRTY = 'dirty:'
/** A cheap fingerprint of all records. If it does not match after loading, some records were rolled back or lost. */
const stamp = (r: Rec) => (r.updatedAt % 2147483647) + 1

/** All data in memory, written through to the backend. Local data is always the main copy. */
export class Store {
  private recs = new Map<string, Rec>()
  private sum = 0
  private kv: KV = {}
  private revs: Partial<Record<RecType | 'kv', number>> = {}
  private subs = new Set<() => void>()
  private pendingRecs = new Map<string, Rec>()
  private pendingKv: KV = {}
  private pendingDrop = new Set<string>()
  private pendingBackup: string | null = null
  private writing: Promise<void> | null = null
  private retry: ReturnType<typeof setTimeout> | undefined
  private channel: BroadcastChannel | null = null
  deviceId = ''
  ready = false
  saveError = false
  /** Files that were damaged and came back from a backup copy (Mac). */
  restored: string[] = []
  rev = 0
  /** Called after the user changes something (not after a merge from sync). */
  onLocalChange: (() => void) | null = null

  constructor(readonly backend: Backend, private now: () => number = Date.now) {}

  async init(channelName?: string): Promise<void> {
    const loaded = await this.backend.load()
    this.kv = loaded.kv
    let records = loaded.records
    const version = typeof this.kv.schema === 'number' ? this.kv.schema : records.length ? 1 : SCHEMA
    if (version > SCHEMA) throw new NewerDataError()
    if (version < SCHEMA) {
      await this.backend.backup(`before-v${SCHEMA}`)
      for (let v = version; v < SCHEMA; v++) records = MIGRATIONS[v]?.(records) ?? records
      await this.backend.save(records, { schema: SCHEMA })
    }
    this.recs = new Map(records.map((r) => [r.id, r]))
    this.sum = 0
    for (const r of this.recs.values()) this.sum += stamp(r)
    this.restored = loaded.restored ?? []
    this.deviceId = typeof this.kv.deviceId === 'string' ? this.kv.deviceId : ''
    // The app was closed in the middle of clearing, or a damaged file came back from an older copy.
    const whole = this.sum
    const shorter = this.purge()
    if (this.pendingDrop.size) this.setKv({ ...shorter, sum: this.sum })
    // Records went back in time (a restored file, a damaged entry): what sync has "already read" must be read again,
    // otherwise the shorter local file would replace the full one in the sync copy.
    if (typeof this.kv.sum === 'number' && this.kv.sum !== this.sum && this.kv.sum !== whole) this.setKv({ sum: this.sum, ...this.rereadSync() })
    if (!this.deviceId || this.kv.schema !== SCHEMA) {
      this.deviceId ||= uuid()
      this.setKv({ deviceId: this.deviceId, schema: SCHEMA })
    }
    if (channelName && typeof BroadcastChannel !== 'undefined') {
      this.channel = new BroadcastChannel(channelName)
      this.channel.onmessage = (e) => this.fromOtherTab(e.data)
    }
    this.ready = true
    this.bump()
  }

  /* ---- Reading ---- */

  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f) } }
  revOf(...types: (RecType | 'kv')[]): string { return types.map((t) => this.revs[t] ?? 0).join('.') }
  get<T extends RecType>(id: string): Rec<T> | undefined { return this.recs.get(id) as Rec<T> | undefined }
  all<T extends RecType>(type: T): Rec<T>[] {
    const out: Rec<T>[] = []
    for (const r of this.recs.values()) if (r.type === type && !r.deleted) out.push(r as Rec<T>)
    return out
  }
  everything(): Rec[] { return [...this.recs.values()] }
  getKv<T>(key: string): T | undefined { return this.kv[key] as T | undefined }
  kvKeys(prefix: string): string[] { return Object.keys(this.kv).filter((k) => k.startsWith(prefix)) }

  /* ---- Writing ---- */

  put<T extends RecType>(type: T, payload: Payloads[T], id: string = uuid()): Rec<T> {
    return this.write({ id, type, payload, deleted: false })
  }
  patch<T extends RecType>(id: string, patch: Partial<Payloads[T]>): void {
    const old = this.recs.get(id)
    if (!old) return
    const payload = { ...old.payload, ...patch } as Record<string, unknown>
    for (const k of Object.keys(payload)) if (payload[k] === undefined) delete payload[k]
    this.write({ id, type: old.type, payload: payload as never, deleted: old.deleted })
  }
  /** The payload stays in the record, so that a deletion can be undone. */
  setDeleted(id: string, deleted: boolean): void {
    const old = this.recs.get(id)
    if (old && old.deleted !== deleted) this.write({ ...old, deleted })
  }

  private write<T extends RecType>(r: { id: string; type: T; payload: Payloads[T]; deleted: boolean }): Rec<T> {
    const old = this.recs.get(r.id)
    // Always later than the version it replaces, even if the clock of another device runs ahead.
    // And later than the last clearing, otherwise it would count as cleared.
    const updatedAt = Math.max(this.now(), (old?.updatedAt ?? 0) + 1, this.clearedAt + 1)
    const rec = { id: r.id, type: r.type, updatedAt, deleted: r.deleted, dev: this.deviceId, payload: r.payload } as Rec<T>
    const dirty: KV = { [DIRTY + monthOf(updatedAt)]: uuid() }
    // The old version leaves the file of its month.
    if (old && old.dev === this.deviceId && monthOf(old.updatedAt) !== monthOf(updatedAt)) dirty[DIRTY + monthOf(old.updatedAt)] = uuid()
    this.commit([rec as Rec], dirty)
    this.bump()
    this.onLocalChange?.()
    return rec
  }

  private hold(r: Rec) {
    const old = this.recs.get(r.id)
    this.sum += stamp(r) - (old ? stamp(old) : 0)
    this.recs.set(r.id, r)
    this.revs[r.type] = (this.revs[r.type] ?? 0) + 1
  }
  /** Records and their "to be sent" marks go to the disk in one step. */
  private commit(records: Rec[], kv: KV = {}) {
    for (const r of records) { this.hold(r); this.pendingRecs.set(r.id, r) }
    if (records.some((r) => r.id === CLEARED)) kv = { ...kv, ...this.purge() }
    this.channel?.postMessage({ records })
    this.setKv({ ...kv, sum: this.sum })
  }
  private get clearedAt() { return this.recs.get(CLEARED)?.updatedAt ?? 0 }
  /** Takes out everything the last clearing has made void. Returns the marks of own files that got shorter. */
  private purge(persist = true): KV {
    const at = this.clearedAt
    const dirty: KV = {}
    for (const r of this.recs.values()) {
      if (!isVoid(r, at)) continue
      this.recs.delete(r.id)
      this.sum -= stamp(r)
      this.revs[r.type] = (this.revs[r.type] ?? 0) + 1
      this.pendingRecs.delete(r.id)
      if (r.dev === this.deviceId) dirty[DIRTY + monthOf(r.updatedAt)] ??= uuid()
      if (persist) { this.pendingDrop.add(r.id); this.pendingBackup = 'before-clear' }
    }
    return dirty
  }
  private rereadSync(): KV {
    const m = this.kv.sync
    return m && typeof m === 'object' ? { sync: { ...m, shas: {}, etag: null } } : {}
  }

  /** Takes records from another device or a file. Returns how many of them were news. */
  merge(incoming: unknown[], opts: { own?: boolean } = {}): number {
    const seen = new Map<string, Rec>()
    const at = this.clearedAt
    for (const x of incoming) {
      if (!isRec(x)) continue
      const old = seen.get(x.id) ?? this.recs.get(x.id)
      // Before the clearing. From another device: it does not know yet. From a file: the user wants it back.
      const late = isVoid(x, at)
      if (opts.own ? x.id === CLEARED : late) continue
      const next = opts.own ? { ...x, dev: this.deviceId, updatedAt: late ? at + 1 : x.updatedAt } : x
      if (old && (opts.own ? old.updatedAt >= next.updatedAt : newer(old, next) === old)) continue
      seen.set(x.id, next)
    }
    const news = [...seen.values()]
    if (!news.length) return 0
    const dirty: KV = {}
    if (opts.own) for (const r of news) dirty[DIRTY + monthOf(r.updatedAt)] ??= uuid()
    this.commit(news, dirty)
    this.bump()
    if (opts.own) this.onLocalChange?.()
    return news.length
  }

  setKv(kv: KV) {
    for (const [k, v] of Object.entries(kv)) {
      if (v === undefined) delete this.kv[k]; else this.kv[k] = v
      this.pendingKv[k] = v
    }
    this.revs.kv = (this.revs.kv ?? 0) + 1
    this.schedule()
  }

  private bump() { this.rev++; this.subs.forEach((f) => f()) }

  /* ---- Persistence: starts at once, never drops anything that failed to save ---- */

  private get pending() { return this.pendingRecs.size > 0 || this.pendingDrop.size > 0 || Object.keys(this.pendingKv).length > 0 }
  private schedule() {
    if (this.writing || !this.pending) return
    this.writing = this.drain().then((ok) => {
      this.writing = null
      // Something may have arrived in the very last moment.
      if (ok) this.schedule()
    })
  }
  /** Returns false when saving failed; it is repeated later. */
  private async drain(): Promise<boolean> {
    while (this.pending) {
      const recs = this.pendingRecs
      const kv = this.pendingKv
      const drop = [...this.pendingDrop].filter((id) => !this.recs.has(id))
      let backup = this.pendingBackup
      this.pendingRecs = new Map()
      this.pendingKv = {}
      this.pendingDrop = new Set()
      this.pendingBackup = null
      try {
        // First a copy, then the mark "cleared", then the clearing itself: stopped anywhere, it is finished at the next start.
        if (backup) { await this.backend.backup(backup); backup = null }
        await this.backend.save([...recs.values()], kv)
        if (drop.length) await this.backend.drop(drop)
        if (this.saveError) { this.saveError = false; this.bump() }
      } catch {
        // Newer changes made meanwhile win over the ones that failed.
        this.pendingRecs = new Map([...recs, ...this.pendingRecs])
        this.pendingKv = { ...kv, ...this.pendingKv }
        for (const id of drop) this.pendingDrop.add(id)
        this.pendingBackup ??= backup
        this.saveError = true
        this.bump()
        clearTimeout(this.retry)
        this.retry = setTimeout(() => this.schedule(), 3000)
        return false
      }
    }
    return true
  }
  /** Resolves when everything is on disk (or the attempt failed and will be repeated). */
  async flush(): Promise<boolean> {
    // The attempt under way may have started before the trouble was over, so one more is made.
    for (let i = 0; i < 2 && this.pending || this.writing; i++) {
      this.schedule()
      while (this.writing) await this.writing
    }
    return !this.pending
  }

  private fromOtherTab(m: { records?: unknown[]; reload?: boolean }) {
    if (m.reload) { location.reload(); return }
    const kv: KV = {}
    for (const r of m.records ?? []) {
      if (!isRec(r)) continue
      const old = this.recs.get(r.id)
      if (isVoid(r, this.clearedAt) || (old && newer(old, r) === old)) continue
      this.hold(r)
      // The disk is the business of the tab where it happened.
      if (r.id === CLEARED) this.purge(false)
      // A new mark, so that a sending already under way in this tab does not clear it.
      if (r.dev === this.deviceId) kv[DIRTY + monthOf(r.updatedAt)] ??= uuid()
    }
    if (Object.keys(kv).length) this.setKv(kv)
    this.bump()
  }

  /* ---- For sync ---- */

  dirtyMonths(): { month: string; mark: unknown }[] {
    return this.kvKeys(DIRTY).map((k) => ({ month: k.slice(DIRTY.length), mark: this.kv[k] })).sort((a, b) => (a.month < b.month ? 1 : -1))
  }
  /** Clears the mark only if nothing changed since it was read. */
  clearDirty(month: string, mark: unknown) { if (this.kv[DIRTY + month] === mark) this.setKv({ [DIRTY + month]: undefined }) }
  markDirty(month: string) { this.setKv({ [DIRTY + month]: uuid() }) }
  markAllDirty() {
    const kv: KV = {}
    for (const r of this.recs.values()) if (r.dev === this.deviceId) kv[DIRTY + monthOf(r.updatedAt)] ??= uuid()
    this.setKv(kv)
  }
  ownRecords(month: string): Rec[] {
    const out: Rec[] = []
    for (const r of this.recs.values()) if (r.dev === this.deviceId && monthOf(r.updatedAt) === month) out.push(r)
    return out.sort((a, b) => a.updatedAt - b.updatedAt || (a.id < b.id ? -1 : 1))
  }

  /**
   * Start from zero on every device. Solves, attempts, formula marks and exams go; options, own formulas and sync stay.
   * Throws if it could not be written to the disk.
   */
  async clear(): Promise<void> {
    if (!(await this.flush())) throw new Error('disk')
    const at = Math.max(this.now(), this.clearedAt + 1)
    const mark = { id: CLEARED, type: 'setting', updatedAt: at, deleted: false, dev: this.deviceId, payload: { key: 'cleared', value: at } } as Rec
    // Written by a clock that runs ahead: the mark does not reach them, so they are deleted one by one.
    const ahead = [...this.recs.values()].filter((r) => isResult(r) && !r.deleted && r.updatedAt > at)
      .map((r): Rec => ({ ...r, deleted: true, dev: this.deviceId, updatedAt: r.updatedAt + 1 }))
    const dirty: KV = {}
    for (const r of [mark, ...ahead]) dirty[DIRTY + monthOf(r.updatedAt)] ??= uuid()
    this.commit([mark, ...ahead], dirty)
    this.bump()
    this.onLocalChange?.()
    if (!(await this.flush())) throw new Error('disk')
  }

  /** Clears this device. It comes back as a new device, so nothing in the sync copy is touched. */
  async wipe(): Promise<void> {
    await this.flush()
    await this.backend.wipe()
    this.recs.clear()
    this.sum = 0
    this.kv = {}
    this.pendingRecs.clear()
    this.pendingKv = {}
    this.pendingDrop.clear()
    this.pendingBackup = null
    this.deviceId = uuid()
    this.setKv({ deviceId: this.deviceId, schema: SCHEMA })
    for (const t of ['solve', 'attempt', 'status', 'alg', 'exam', 'setting'] as const) this.revs[t] = (this.revs[t] ?? 0) + 1
    this.channel?.postMessage({ reload: true })
    this.bump()
    await this.flush()
  }
}
