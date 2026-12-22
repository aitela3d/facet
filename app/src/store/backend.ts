import { native } from '../platform'
import { isRec, monthOf, type Rec } from './types'

export type KV = Record<string, unknown>
export interface Loaded { records: Rec[]; kv: KV; rejected: number; restored?: string[] }
/** The one interface between the app and the place where data is kept. */
export interface Backend {
  load(): Promise<Loaded>
  /** kv values of undefined delete the entry. Records and kv are written together. */
  save(records: Rec[], kv: KV): Promise<void>
  /** Takes records out for good. Only after a backup. */
  drop(ids: readonly string[]): Promise<void>
  /** A copy of everything, made before anything risky. */
  backup(label: string): Promise<void>
  wipe(): Promise<void>
  getToken(): Promise<string | null>
  setToken(token: string | null): Promise<void>
}

/* ---------- Browser ---------- */

const done = (tx: IDBTransaction) => new Promise<void>((ok, no) => {
  tx.oncomplete = () => ok()
  tx.onerror = () => no(tx.error)
  tx.onabort = () => no(tx.error ?? new Error('aborted'))
})
const result = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })

export class IdbBackend implements Backend {
  private db: Promise<IDBDatabase> | null = null
  constructor(private name = 'facet') {}

  private open(): Promise<IDBDatabase> {
    this.db ??= new Promise<IDBDatabase>((ok, no) => {
      const r = indexedDB.open(this.name, 1)
      r.onupgradeneeded = () => {
        r.result.createObjectStore('records', { keyPath: 'id' })
        r.result.createObjectStore('kv')
        r.result.createObjectStore('backups')
        r.result.createObjectStore('secret')
      }
      r.onsuccess = () => {
        const db = r.result
        db.onclose = () => { this.db = null }
        db.onversionchange = () => { db.close(); this.db = null }
        ok(db)
      }
      r.onerror = () => no(r.error)
    }).catch((e) => { this.db = null; throw e })
    return this.db
  }

  /** iPhone sometimes drops the connection of a sleeping app: reopen once and repeat. */
  private async run<T>(job: (db: IDBDatabase) => Promise<T>): Promise<T> {
    try { return await job(await this.open()) } catch {
      this.db = null
      return job(await this.open())
    }
  }

  load() {
    return this.run(async (db) => {
      const tx = db.transaction(['records', 'kv'])
      const kvStore = tx.objectStore('kv')
      const [all, keys, values] = await Promise.all([result(tx.objectStore('records').getAll()), result(kvStore.getAllKeys()), result(kvStore.getAll())])
      const records = all.filter(isRec)
      return { records, kv: Object.fromEntries(keys.map((k, i) => [String(k), values[i]])), rejected: all.length - records.length }
    })
  }
  save(records: Rec[], kv: KV) {
    return this.run(async (db) => {
      const tx = db.transaction(['records', 'kv'], 'readwrite', { durability: 'strict' })
      const end = done(tx)
      const rs = tx.objectStore('records')
      for (const r of records) rs.put(r)
      const ks = tx.objectStore('kv')
      for (const [k, v] of Object.entries(kv)) if (v === undefined) ks.delete(k); else ks.put(v, k)
      await end
    })
  }
  drop(ids: readonly string[]) {
    return this.run(async (db) => {
      const tx = db.transaction('records', 'readwrite', { durability: 'strict' })
      const end = done(tx)
      for (const id of ids) tx.objectStore('records').delete(id)
      await end
    })
  }
  backup(label: string) {
    return this.run(async (db) => {
      const tx = db.transaction(['records', 'backups'], 'readwrite')
      const end = done(tx)
      const all = tx.objectStore('records').getAll()
      all.onsuccess = () => { tx.objectStore('backups').put(all.result, `${label}-${Date.now()}`) }
      await end
    })
  }
  wipe() {
    return this.run(async (db) => {
      const tx = db.transaction(['records', 'kv', 'backups', 'secret'], 'readwrite')
      const end = done(tx)
      for (const s of ['records', 'kv', 'backups', 'secret']) tx.objectStore(s).clear()
      await end
    })
  }
  getToken() { return this.run(async (db) => ((await result(db.transaction('secret').objectStore('secret').get('token'))) as string | undefined) ?? null) }
  setToken(token: string | null) {
    return this.run(async (db) => {
      const tx = db.transaction('secret', 'readwrite')
      const end = done(tx)
      if (token) tx.objectStore('secret').put(token, 'token'); else tx.objectStore('secret').delete('token')
      await end
    })
  }
}

/* ---------- Mac: JSON files through the bridge ---------- */

const fileOf = (r: Rec) => {
  const at = (r.payload as { at?: number }).at
  return at === undefined ? 'records-other.json' : `records-${monthOf(at)}.json`
}

type Call = <T>(op: string, args?: object) => Promise<T>
export class MacBackend implements Backend {
  private files = new Map<string, Map<string, Rec>>()
  private kv: KV = {}
  constructor(private call: Call = native) {}

  async load(): Promise<Loaded> {
    const raw = await this.call<Record<string, string>>('load')
    const records: Rec[] = []
    let rejected = 0
    let restored: string[] = []
    this.files.clear()
    for (const [name, text] of Object.entries(raw)) {
      if (name === 'state.json') this.kv = JSON.parse(text) as KV
      if (name === 'restored') restored = JSON.parse(text) as string[]
      if (!name.startsWith('records-')) continue
      const list = JSON.parse(text) as unknown[]
      const good = list.filter(isRec)
      rejected += list.length - good.length
      this.files.set(name, new Map(good.map((r) => [r.id, r])))
      records.push(...good)
    }
    // Nothing is lost if some entry cannot be read: keep the original files aside first.
    if (rejected) await this.call('backup', { label: 'before-cleanup' })
    return { records, kv: { ...this.kv }, rejected, restored }
  }
  async save(records: Rec[], kv: KV) {
    const touched = new Set<string>()
    for (const r of records) {
      const name = fileOf(r)
      let m = this.files.get(name)
      if (!m) this.files.set(name, (m = new Map()))
      m.set(r.id, r)
      touched.add(name)
    }
    for (const [k, v] of Object.entries(kv)) if (v === undefined) delete this.kv[k]; else this.kv[k] = v
    // Sync marks go first: an extra mark is harmless, a missing one would leave a solve unsent.
    const files: [string, string][] = []
    if (Object.keys(kv).length) files.push(['state.json', JSON.stringify(this.kv)])
    for (const name of touched) files.push([name, JSON.stringify([...this.files.get(name)!.values()])])
    if (files.length) await this.call('write', { files })
  }
  async drop(ids: readonly string[]) {
    const gone = new Set(ids)
    const short = [...this.files].filter(([, m]) => ids.some((id) => m.has(id)))
      .map(([name, m]) => [name, new Map([...m].filter(([id]) => !gone.has(id)))] as const)
    if (!short.length) return
    await this.call('write', { files: short.map(([name, m]) => [name, JSON.stringify([...m.values()])]) })
    // Only after the disk agreed: a failed attempt is repeated in full.
    for (const [name, m] of short) this.files.set(name, m)
  }
  async backup(label: string) { await this.call('backup', { label }) }
  async wipe() {
    await this.call('backup', { label: 'before-wipe' })
    await this.call('remove', { names: [...this.files.keys(), 'state.json'] })
    await this.call('keyDelete')
    this.files.clear()
    this.kv = {}
  }
  async getToken() {
    try { return (await this.call<string | null>('keyGet')) || null } catch { throw new Error('keychain') }
  }
  async setToken(token: string | null) {
    if (!token) await this.call('keyDelete')
    else if (!(await this.call<boolean>('keySet', { value: token }))) throw new Error('keychain')
  }
}

/* ---------- Tests ---------- */

export class MemoryBackend implements Backend {
  records = new Map<string, Rec>()
  kv: KV = {}
  token: string | null = null
  backups: string[] = []
  fail = false
  async load() { return { records: structuredClone([...this.records.values()]), kv: structuredClone(this.kv), rejected: 0 } }
  async save(records: Rec[], kv: KV) {
    if (this.fail) throw new Error('disk full')
    for (const r of records) this.records.set(r.id, structuredClone(r))
    for (const [k, v] of Object.entries(kv)) if (v === undefined) delete this.kv[k]; else this.kv[k] = structuredClone(v)
  }
  async drop(ids: readonly string[]) {
    if (this.fail) throw new Error('disk full')
    for (const id of ids) this.records.delete(id)
  }
  async backup(label: string) {
    if (this.fail) throw new Error('disk full')
    this.backups.push(label)
  }
  async wipe() { this.records.clear(); this.kv = {}; this.token = null }
  async getToken() { return this.token }
  async setToken(t: string | null) { this.token = t }
}
