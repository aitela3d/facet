import type { Store } from '../store/store'
import { SCHEMA } from '../store/types'

export const REPO_NAME = 'facet-data'
export const API = 'https://api.github.com'

export type SyncError = 'token' | 'access' | 'no-repo' | 'public' | 'limit' | 'offline' | 'server' | 'conflict' | 'keychain' | 'newer'
export class SyncFail extends Error {
  constructor(readonly code: SyncError, readonly retryAt = 0) { super(code) }
}
/** Sync was turned off or got another key while a run was under way: that run must not write anything more. */
class Stale extends Error {}
/** Troubles that pass by themselves. */
export const PASSING: readonly SyncError[] = ['offline', 'limit', 'server', 'conflict']
/** Troubles that stay until the user does something. */
export const needsUser = (e: SyncError | null) => e !== null && !PASSING.includes(e)
export interface SyncStatus { state: 'off' | 'idle' | 'busy' | 'error'; error: SyncError | null; lastSync: number | null }

interface Meta { repo: string; branch: string; etag: string | null; shas: Record<string, string>; lastSync: number | null }
interface DeviceFile { v: number; device: string; month: string; records: unknown[] }

const FILE = /^devices\/[\w-]{1,64}\/\d{4}-\d{2}\.json$/

export function toBase64(text: string): string {
  const bytes = new TextEncoder().encode(text)
  let bin = ''
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(bin)
}

/**
 * Every device writes only its own files, devices/<device>/<month>.json, and reads everybody's.
 * The key goes only into the Authorization header: never into addresses, messages or logs.
 */
export class SyncEngine {
  status: SyncStatus = { state: 'off', error: null, lastSync: null }
  private token: string | null = null
  private running: Promise<boolean> | null = null
  private subs = new Set<() => void>()
  private epoch = 0
  private fails = 0
  retryAt = 0

  constructor(
    private store: Store,
    private net: typeof fetch = (...a) => fetch(...a),
    private now: () => number = Date.now,
    private pause: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
  ) {}

  subscribe = (f: () => void) => { this.subs.add(f); return () => { this.subs.delete(f) } }
  private set(p: Partial<SyncStatus>) { this.status = { ...this.status, ...p }; this.subs.forEach((f) => f()) }
  private get meta(): Meta | undefined { return this.store.getKv<Meta>('sync') }
  private saveMeta(p: Partial<Meta>) { this.store.setKv({ sync: { ...this.meta!, ...p } }) }
  get connected() { return this.token !== null && !!this.meta }
  get repo() { return this.meta?.repo ?? null }

  async init(): Promise<void> {
    if (this.meta) await this.readKey()
  }

  /** Takes the saved key. "The system did not give it" and "there is no key" are different troubles. */
  async readKey(): Promise<void> {
    const epoch = this.epoch
    let token: string | null = null
    let error: SyncError = 'token'
    try { token = await this.store.backend.getToken() } catch (e) { if (e instanceof Error && e.message === 'keychain') error = 'keychain' }
    if (epoch !== this.epoch || !this.meta) return // another key was pasted meanwhile
    this.token = token
    this.set({ ...(token ? { state: 'idle', error: null } : { state: 'error', error }), lastSync: this.meta.lastSync })
  }

  /** Checks the key, finds the private repository of its owner and remembers both. */
  async connect(raw: string): Promise<SyncError | null> {
    const token = raw.trim()
    if (!/^[\x21-\x7e]{20,300}$/.test(token)) return 'token'
    try {
      const user = (await (await this.call('GET', '/user', { token })).json()) as { login: string }
      const res = await this.call('GET', `/repos/${encodeURIComponent(user.login)}/${REPO_NAME}`, { token, allow: [404, 403] })
      if (!res.ok) throw new SyncFail('no-repo')
      const repo = (await res.json()) as { full_name: string; private: boolean; default_branch: string }
      if (!repo.private) throw new SyncFail('public')
      try { await this.store.backend.setToken(token) } catch { throw new SyncFail('keychain') }
      this.restart()
      this.token = token
      if (this.meta?.repo === repo.full_name) this.saveMeta({ branch: repo.default_branch, etag: null })
      else {
        this.store.setKv({ sync: { repo: repo.full_name, branch: repo.default_branch, etag: null, shas: {}, lastSync: null } satisfies Meta })
        this.store.markAllDirty()
      }
      this.set({ state: 'idle', error: null, lastSync: this.meta?.lastSync ?? null })
      return null
    } catch (e) {
      return e instanceof SyncFail ? e.code : 'server'
    }
  }

  /** Whatever is still running belongs to the past from now on. */
  private restart() { this.epoch++; this.running = null; this.retryAt = 0; this.fails = 0 }

  async disconnect(): Promise<void> {
    this.restart()
    this.token = null
    await this.store.backend.setToken(null).catch(() => {})
    this.store.setKv({ sync: undefined })
    this.set({ state: 'off', error: null, lastSync: null })
  }

  /** Pull, then push. With pushOnly the reading is skipped: used while the app is closing. */
  sync(opts: { pushOnly?: boolean; force?: boolean } = {}): Promise<boolean> {
    if (this.running) return this.running
    if (!this.connected || (!opts.force && this.now() < this.retryAt)) return Promise.resolve(false)
    const run: Promise<boolean> = this.run(!!opts.pushOnly).finally(() => { if (this.running === run) this.running = null })
    this.running = run
    return run
  }

  private async run(pushOnly: boolean): Promise<boolean> {
    const epoch = this.epoch
    const alive = () => { if (epoch !== this.epoch) throw new Stale() }
    this.set({ state: 'busy' })
    try {
      if (!pushOnly) await this.pull(alive)
      for (let attempt = 0; ; attempt++) {
        try { await this.push(alive); break } catch (e) {
          if (!(e instanceof SyncFail) || e.code !== 'conflict' || attempt >= 3) throw e
          // Another device wrote at the same moment: read again and repeat. Its files are not ours, so nothing is lost.
          await this.pause(300 * 2 ** attempt)
          alive()
          await this.pull(alive, true)
        }
      }
      const lastSync = this.now()
      this.saveMeta({ lastSync })
      this.retryAt = 0
      this.fails = 0
      this.set({ state: 'idle', error: null, lastSync })
      return true
    } catch (e) {
      if (epoch !== this.epoch) return false
      const fail = e instanceof SyncFail ? e : new SyncFail('server')
      // 2, 4, 8… minutes, at most half an hour.
      this.retryAt = fail.retryAt || this.now() + (fail.code === 'offline' ? 15_000 : Math.min(1_800_000, 120_000 * 2 ** this.fails++))
      if (this.meta) this.set({ state: 'error', error: fail.code })
      return false
    }
  }

  private async pull(alive: () => void, fresh = false): Promise<void> {
    const m = this.meta!
    const res = await this.call('GET', `/repos/${m.repo}/git/trees/${encodeURIComponent(m.branch)}?recursive=1`, {
      headers: m.etag && !fresh ? { 'If-None-Match': m.etag } : {}, allow: [304, 404, 409],
    })
    alive()
    if (res.status === 304) return
    if (!res.ok) {
      // A repository without a single file answers 404 or 409. Make sure it is really still there.
      await this.call('GET', `/repos/${m.repo}`)
      alive()
      this.forgetGone(new Set())
      return
    }
    const tree = (await res.json()) as { truncated?: boolean; tree: { path: string; type: string; sha: string }[] }
    alive()
    if (!tree.truncated) this.forgetGone(new Set(tree.tree.map((f) => f.path)))
    let newerSeen = false
    for (const f of tree.tree) {
      if (f.type !== 'blob' || !FILE.test(f.path) || this.meta!.shas[f.path] === f.sha) continue
      const blob = await this.call('GET', `/repos/${m.repo}/git/blobs/${f.sha}`, { headers: { Accept: 'application/vnd.github.raw+json' } })
      let data: DeviceFile
      try { data = JSON.parse(await blob.text()) as DeviceFile } catch { continue } // a broken file must not stop the others
      alive()
      if (typeof data?.v !== 'number' || !Array.isArray(data.records)) continue
      if (data.v > SCHEMA) { newerSeen = true; continue }
      this.store.merge(data.records)
      // The file is marked as read only after its records are on disk.
      if (!(await this.store.flush())) throw new SyncFail('server')
      alive()
      this.saveMeta({ shas: { ...this.meta!.shas, [f.path]: f.sha } })
    }
    if (newerSeen) throw new SyncFail('newer')
    this.saveMeta({ etag: res.headers.get('etag') })
  }

  /** Files that are no longer in the repository (it was cleared or made anew). Our own ones are sent again. */
  private forgetGone(present: ReadonlySet<string>) {
    const shas = { ...this.meta!.shas }
    let changed = false
    for (const path of Object.keys(shas)) {
      if (present.has(path)) continue
      delete shas[path]
      changed = true
      const [, dev, file] = path.split('/')
      if (dev === this.store.deviceId && file) this.store.markDirty(file.replace('.json', ''))
    }
    if (changed) this.saveMeta({ shas })
  }

  private async push(alive: () => void): Promise<void> {
    for (const { month, mark } of this.store.dirtyMonths()) {
      const path = `devices/${this.store.deviceId}/${month}.json`
      const records = this.store.ownRecords(month)
      const sha = this.meta!.shas[path]
      if (!records.length && !sha) { this.store.clearDirty(month, mark); continue }
      const file: DeviceFile = { v: SCHEMA, device: this.store.deviceId, month, records }
      const body = JSON.stringify({ message: 'sync', content: toBase64(JSON.stringify(file)), ...(sha ? { sha } : {}) })
      const res = await this.call('PUT', `/repos/${this.meta!.repo}/contents/${path}`, { body, allow: [409, 422] })
      alive()
      if (!res.ok) throw new SyncFail('conflict')
      const out = (await res.json()) as { content: { sha: string } }
      alive()
      this.saveMeta({ shas: { ...this.meta!.shas, [path]: out.content.sha } })
      this.store.clearDirty(month, mark)
    }
  }

  private async call(method: string, path: string, o: { headers?: Record<string, string>; body?: string; allow?: number[]; token?: string } = {}): Promise<Response> {
    let res: Response
    try {
      res = await this.net(API + path, {
        method, cache: 'no-store', credentials: 'omit', referrerPolicy: 'no-referrer',
        // Small requests may finish even when the page is already closing.
        keepalive: !!o.body && o.body.length < 60_000,
        headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${o.token ?? this.token}`, 'X-GitHub-Api-Version': '2022-11-28', ...o.headers },
        ...(o.body ? { body: o.body } : {}),
      })
    } catch { throw new SyncFail('offline') }
    if (res.ok) return res
    if (res.status === 401) throw new SyncFail('token')
    const wait = Number(res.headers.get('retry-after'))
    if (res.status === 429 || (res.status === 403 && (res.headers.get('x-ratelimit-remaining') === '0' || wait > 0))) {
      const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000
      throw new SyncFail('limit', wait > 0 ? this.now() + wait * 1000 : reset > this.now() ? reset : this.now() + 60_000)
    }
    if (o.allow?.includes(res.status)) return res
    if (res.status === 403 || res.status === 404) throw new SyncFail('access')
    throw new SyncFail('server')
  }
}
