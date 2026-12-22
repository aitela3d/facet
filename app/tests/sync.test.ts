import { describe, expect, it } from 'vitest'
import { MemoryBackend } from '../src/store/backend'
import { Store } from '../src/store/store'
import type { Solve } from '../src/store/types'
import { SyncEngine, needsUser } from '../src/sync/engine'

const KEY = 'test-key-0000000000000000'
const solve = (at: number, ms = 20000): Solve => ({ at, ms, penalty: 0, scramble: "R U R'" })
const sha = (s: string) => { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return `s${h.toString(16)}-${s.length}` }

/** Imitation of the few GitHub calls the app makes. No network. */
class FakeHub {
  files = new Map<string, string>()
  log: string[] = []
  key = KEY
  private = true
  exists = true
  next: { status: number; headers?: Record<string, string>; times?: number; on?: RegExp } | null = null
  offline = false
  beforePut: (() => void) | null = null
  fetch = (async (url: string, init: RequestInit) => {
    const path = url.replace('https://api.github.com', '')
    const h = init.headers as Record<string, string>
    this.log.push(`${init.method} ${path}`)
    expect(url).not.toContain(KEY)
    if (this.offline) throw new TypeError('network')
    const reply = (status: number, body: unknown = {}, headers: Record<string, string> = {}) =>
      new Response(status === 304 ? null : typeof body === 'string' ? body : JSON.stringify(body), { status, headers })
    if (this.next && (!this.next.on || this.next.on.test(`${init.method} ${path}`))) {
      const n = this.next
      if (!n.times || --n.times <= 0) this.next = null
      return reply(n.status, {}, n.headers)
    }
    if (h.Authorization !== `Bearer ${this.key}`) return reply(401)
    if (path === '/user') return reply(200, { login: 'me' })
    if (!this.exists) return reply(404)
    if (path === '/repos/me/facet-data') return reply(200, { full_name: 'me/facet-data', private: this.private, default_branch: 'main' })
    if (path.startsWith('/repos/me/facet-data/git/trees/main')) {
      if (!this.files.size) return reply(409)
      const tree = [...this.files].map(([p, c]) => ({ path: p, type: 'blob', sha: sha(c) }))
      const etag = `"${sha(JSON.stringify(tree))}"`
      return h['If-None-Match'] === etag ? reply(304) : reply(200, { tree }, { etag })
    }
    const blob = /git\/blobs\/(.+)$/.exec(path)
    if (blob) return reply(200, [...this.files.values()].find((c) => sha(c) === blob[1])!)
    const put = /contents\/(.+)$/.exec(path)
    if (put && init.method === 'PUT') {
      this.beforePut?.()
      const b = JSON.parse(init.body as string) as { content: string; sha?: string }
      const cur = this.files.get(put[1]!)
      if (cur !== undefined && !b.sha) return reply(422)
      if (cur !== undefined && b.sha !== sha(cur)) return reply(409)
      const text = new TextDecoder().decode(Uint8Array.from(atob(b.content), (c) => c.charCodeAt(0)))
      this.files.set(put[1]!, text)
      return reply(cur === undefined ? 201 : 200, { content: { sha: sha(text) } })
    }
    throw new Error('unexpected ' + path)
  }) as typeof fetch
}

let clock = Date.UTC(2026, 11, 20)
const now = () => (clock += 10)
async function device(hub: FakeHub, back = new MemoryBackend()) {
  const store = new Store(back, now)
  await store.init()
  const sync = new SyncEngine(store, hub.fetch, now, async () => {})
  await sync.init()
  return { store, sync, back }
}
const ids = (s: Store) => s.all('solve').map((r) => r.id).sort()

describe('sync', () => {
  it('solves of two devices add up', async () => {
    const hub = new FakeHub()
    const [a, b] = [await device(hub), await device(hub)]
    for (let i = 0; i < 3; i++) a.store.put('solve', { ...solve(i), note: 'Ёлка 🎄' })
    for (let i = 0; i < 2; i++) b.store.put('solve', solve(100 + i))
    expect(await a.sync.connect(KEY)).toBeNull()
    expect(await b.sync.connect(` ${KEY}\n`)).toBeNull()
    expect(await a.sync.sync()).toBe(true)
    expect(await b.sync.sync()).toBe(true)
    expect(await a.sync.sync()).toBe(true)
    expect(ids(a.store)).toEqual(ids(b.store))
    expect(a.store.all('solve').length).toBe(5)
    expect(b.store.all('solve').filter((r) => r.payload.note === 'Ёлка 🎄').length).toBe(3)
    // Each device wrote only its own file.
    expect([...hub.files.keys()].sort()).toEqual([`devices/${a.store.deviceId}/2026-12.json`, `devices/${b.store.deviceId}/2026-12.json`].sort())
  })
  it('the later edit of one record wins on both devices; deletion arrives', async () => {
    const hub = new FakeHub()
    const [a, b] = [await device(hub), await device(hub)]
    await a.sync.connect(KEY); await b.sync.connect(KEY)
    const r = a.store.put('solve', solve(1))
    const x = a.store.put('solve', solve(2))
    await a.sync.sync(); await b.sync.sync()
    a.store.patch<'solve'>(r.id, { penalty: 2 })
    b.store.patch<'solve'>(r.id, { penalty: 'DNF' })
    b.store.setDeleted(x.id, true)
    await a.sync.sync(); await b.sync.sync(); await a.sync.sync(); await b.sync.sync()
    for (const d of [a, b]) {
      expect(d.store.get<'solve'>(r.id)!.payload.penalty).toBe('DNF')
      expect(ids(d.store)).toEqual([r.id])
    }
    // A third device gets the same picture from scratch.
    const c = await device(hub)
    await c.sync.connect(KEY); await c.sync.sync()
    expect(c.store.get<'solve'>(r.id)!.payload.penalty).toBe('DNF')
    expect(ids(c.store)).toEqual([r.id])
  })
  it('the system did not hand over the saved key: said as it is, and the next attempt works', async () => {
    const hub = new FakeHub()
    const a = await device(hub)
    await a.sync.connect(KEY)
    a.store.put('solve', solve(1))
    await a.store.flush()
    const real = a.back.getToken.bind(a.back)
    a.back.getToken = async () => { throw new Error('keychain') }
    const again = new SyncEngine(a.store, hub.fetch, now, async () => {})
    await again.init()
    expect(again.status).toMatchObject({ state: 'error', error: 'keychain' })
    expect(needsUser(again.status.error)).toBe(true)
    expect(await again.sync({ force: true })).toBe(false)
    expect(ids(a.store).length).toBe(1)
    a.back.getToken = real
    await again.readKey()
    expect(again.status).toMatchObject({ state: 'idle', error: null })
    expect(await again.sync()).toBe(true)
    expect(hub.files.size).toBe(1)
    // Without any key it is another trouble.
    a.back.getToken = async () => null
    await again.readKey()
    expect(again.status.error).toBe('token')
  })
  it('nothing new: one conditional request and no writes', async () => {
    const hub = new FakeHub()
    const a = await device(hub)
    await a.sync.connect(KEY)
    a.store.put('solve', solve(1))
    await a.sync.sync(); await a.sync.sync()
    hub.log = []
    await a.sync.sync()
    expect(hub.log).toEqual(['GET /repos/me/facet-data/git/trees/main?recursive=1'])
  })
  it('an edit in a later month moves the record to the new file', async () => {
    const hub = new FakeHub()
    const a = await device(hub)
    await a.sync.connect(KEY)
    const r = a.store.put('solve', solve(1))
    await a.sync.sync()
    const keep = clock
    clock = Date.UTC(2027, 0, 5)
    a.store.patch<'solve'>(r.id, { penalty: 2 })
    await a.sync.sync()
    clock = keep
    const inFile = (m: string) => (JSON.parse(hub.files.get(`devices/${a.store.deviceId}/${m}.json`)!) as { records: { id: string }[] }).records.map((x) => x.id)
    expect(inFile('2027-01')).toEqual([r.id])
    expect(inFile('2026-12')).toEqual([])
  })
  it('409 from a simultaneous write is repeated', async () => {
    const hub = new FakeHub()
    const a = await device(hub)
    await a.sync.connect(KEY)
    a.store.put('solve', solve(1))
    hub.next = { status: 409, on: /^PUT/, times: 2 }
    expect(await a.sync.sync()).toBe(true)
    expect(hub.files.size).toBe(1)
  })
  it('own file changed behind our back (restored copy): read first, nothing lost', async () => {
    const hub = new FakeHub()
    const back = new MemoryBackend()
    const a = await device(hub, back)
    await a.sync.connect(KEY)
    a.store.put('solve', solve(1))
    await a.sync.sync(); await a.store.flush()
    const old = { records: new Map(back.records), kv: structuredClone(back.kv) }
    a.store.put('solve', solve(2))
    await a.sync.sync()
    // The disk is rolled back to the earlier copy, then a new solve is made.
    const back2 = new MemoryBackend()
    Object.assign(back2, old, { token: KEY })
    const a2 = await device(hub, back2)
    a2.store.put('solve', solve(3))
    expect(await a2.sync.sync()).toBe(true)
    expect(a2.store.all('solve').length).toBe(3)
    // The same with a push that skips reading.
    const back3 = new MemoryBackend()
    Object.assign(back3, { records: new Map(old.records), kv: structuredClone(old.kv), token: KEY })
    const a3 = await device(hub, back3)
    a3.store.put('solve', solve(4))
    expect(await a3.sync.sync({ pushOnly: true })).toBe(true)
    expect(a3.store.all('solve').length).toBe(4)
  })
  it('a wrong or expired key: clear message, data stays, queue stays', async () => {
    const hub = new FakeHub()
    const a = await device(hub)
    expect(await a.sync.connect('nope')).toBe('token')
    expect(await a.sync.connect('wrong-key-000000000000000')).toBe('token')
    expect(a.sync.connected).toBe(false)
    expect(a.back.token).toBeNull()
    await a.sync.connect(KEY)
    a.store.put('solve', solve(1))
    hub.key = 'other'
    expect(await a.sync.sync()).toBe(false)
    expect(a.sync.status).toMatchObject({ state: 'error', error: 'token' })
    expect(a.store.all('solve').length).toBe(1)
    expect(a.store.dirtyMonths().length).toBe(1)
    hub.key = KEY
    expect(await a.sync.sync({ force: true })).toBe(true)
    expect(a.sync.status.error).toBeNull()
  })
  it('refuses a public or missing repository', async () => {
    const hub = new FakeHub()
    const a = await device(hub)
    hub.private = false
    expect(await a.sync.connect(KEY)).toBe('public')
    hub.private = true; hub.exists = false
    expect(await a.sync.connect(KEY)).toBe('no-repo')
    expect(hub.files.size).toBe(0)
  })
  it('limit, no rights, server trouble, no network', async () => {
    const hub = new FakeHub()
    const a = await device(hub)
    await a.sync.connect(KEY)
    a.store.put('solve', solve(1))
    const reset = Math.floor(clock / 1000) + 600
    const cases: [NonNullable<FakeHub['next']>, string][] = [
      [{ status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) } }, 'limit'],
      [{ status: 429, headers: { 'retry-after': '30' } }, 'limit'],
      [{ status: 403, on: /^PUT/ }, 'access'],
      [{ status: 500 }, 'server'],
    ]
    for (const [next, code] of cases) {
      hub.next = next
      expect(await a.sync.sync({ force: true })).toBe(false)
      expect(a.sync.status.error).toBe(code)
      hub.log = []
      expect(await a.sync.sync()).toBe(false) // waits, does not hammer the server
      expect(hub.log).toEqual([])
    }
    hub.next = { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(reset) } }
    await a.sync.sync({ force: true })
    expect(a.sync.retryAt).toBe(reset * 1000)
    hub.offline = true
    await a.sync.sync({ force: true })
    expect(a.sync.status.error).toBe('offline')
    hub.offline = false
    expect(await a.sync.sync({ force: true })).toBe(true)
    expect(a.store.dirtyMonths()).toEqual([])
  })
  it('the queue survives a restart', async () => {
    const hub = new FakeHub()
    const back = new MemoryBackend()
    const a = await device(hub, back)
    await a.sync.connect(KEY)
    hub.offline = true
    a.store.put('solve', solve(1))
    await a.sync.sync()
    await a.store.flush()
    hub.offline = false
    const again = await device(hub, back)
    expect(again.sync.connected).toBe(true)
    expect(await again.sync.sync()).toBe(true)
    expect(hub.files.size).toBe(1)
  })
  it('a solve made while sending is not lost', async () => {
    const hub = new FakeHub()
    const a = await device(hub)
    await a.sync.connect(KEY)
    a.store.put('solve', solve(1))
    hub.beforePut = () => { hub.beforePut = null; a.store.put('solve', solve(2)) }
    await a.sync.sync()
    expect(a.store.dirtyMonths().length).toBe(1)
    await a.sync.sync()
    expect((JSON.parse([...hub.files.values()][0]!) as { records: unknown[] }).records.length).toBe(2)
  })
  it('broken and foreign files are skipped, newer ones are reported', async () => {
    const hub = new FakeHub()
    hub.files.set('devices/x/2026-01.json', '{broken')
    hub.files.set('devices/y/2026-01.json', JSON.stringify({ v: 1, records: [{ junk: 1 }, null] }))
    hub.files.set('README.md', 'hi')
    const a = await device(hub)
    await a.sync.connect(KEY)
    expect(await a.sync.sync()).toBe(true)
    expect(a.store.everything()).toEqual([])
    hub.files.set('devices/z/2026-01.json', JSON.stringify({ v: 2, records: [] }))
    expect(await a.sync.sync()).toBe(false)
    expect(a.sync.status.error).toBe('newer')
  })
  it('the key is never written next to the data', async () => {
    const hub = new FakeHub()
    const a = await device(hub)
    await a.sync.connect(KEY)
    a.store.put('solve', solve(1))
    await a.sync.sync(); await a.store.flush()
    expect(JSON.stringify([...a.back.records.values(), a.back.kv, [...hub.files]])).not.toContain(KEY)
  })
  it('records rolled back on disk: everything is read again before the shorter file could replace the full one', async () => {
    const hub = new FakeHub()
    const back = new MemoryBackend()
    const a = await device(hub, back)
    const b = await device(hub)
    await a.sync.connect(KEY); await b.sync.connect(KEY)
    b.store.put('solve', solve(50)); await b.sync.sync()
    a.store.put('solve', solve(1)); await a.sync.sync(); await a.store.flush()
    const old = new Map([...back.records].filter(([, r]) => r.dev === a.store.deviceId))
    a.store.put('solve', solve(2)); a.store.put('solve', solve(3))
    await a.sync.sync(); await a.store.flush()
    // Only the file with records is old, the notes about sync are new: this is what a restored file looks like.
    back.records = old
    const a2 = await device(hub, back)
    a2.store.put('solve', solve(4)); a2.store.put('solve', solve(5)); a2.store.put('solve', solve(6))
    expect(await a2.sync.sync({ pushOnly: true })).toBe(true)
    expect(a2.store.all('solve').length).toBe(7)
    const c = await device(hub)
    await c.sync.connect(KEY); await c.sync.sync()
    expect(c.store.all('solve').length).toBe(7)
  })
  it('repository cleared or made anew: own history is sent again', async () => {
    const hub = new FakeHub()
    const a = await device(hub)
    await a.sync.connect(KEY)
    a.store.put('solve', solve(1)); a.store.put('solve', solve(2))
    await a.sync.sync()
    hub.files.clear()
    expect(await a.sync.sync()).toBe(true)
    expect((JSON.parse([...hub.files.values()][0]!) as { records: unknown[] }).records.length).toBe(2)
    expect(a.store.dirtyMonths()).toEqual([])
  })
  it('clear: both devices and the storage start from zero, sync stays on, new solves add up', async () => {
    const hub = new FakeHub()
    const [a, b] = [await device(hub), await device(hub)]
    await a.sync.connect(KEY); await b.sync.connect(KEY)
    for (let i = 0; i < 4; i++) { a.store.put('solve', solve(i)); b.store.put('solve', solve(50 + i)) }
    a.store.put('setting', { key: 'goal', value: 25 }, 'setting:goal')
    await a.sync.sync(); await b.sync.sync(); await a.sync.sync()
    // The iPhone was out of reach: one solve before the clearing, one after it.
    b.store.put('solve', solve(60))
    await a.store.clear()
    const after = b.store.put('solve', solve(61))
    expect(ids(a.store)).toEqual([])
    expect(await a.sync.sync()).toBe(true)
    expect(a.sync.connected).toBe(true)
    expect(await b.sync.sync()).toBe(true)
    expect(await a.sync.sync()).toBe(true)
    for (const d of [a, b]) {
      expect(ids(d.store)).toEqual([after.id])
      expect(d.store.get<'setting'>('setting:goal')!.payload.value).toBe(25)
      expect(d.store.dirtyMonths()).toEqual([])
      expect(d.back.backups).toEqual(['before-clear'])
      await d.store.flush()
      expect([...d.back.records.values()].filter((r) => r.type === 'solve').length).toBe(1)
    }
    // The files really became short, and a new device sees only the new life.
    const stored = [...hub.files.values()].flatMap((x) => (JSON.parse(x) as { records: { type: string }[] }).records)
    expect(stored.filter((r) => r.type === 'solve').length).toBe(1)
    const c = await device(hub)
    await c.sync.connect(KEY); await c.sync.sync()
    expect(ids(c.store)).toEqual([after.id])
    const more = c.store.put('solve', solve(70))
    await c.sync.sync(); await a.sync.sync()
    expect(ids(a.store)).toEqual([after.id, more.id].sort())
    // Nothing is sent back and forth afterwards.
    hub.log.length = 0
    await a.sync.sync(); await b.sync.sync(); await a.sync.sync()
    expect(hub.log.filter((x) => x.startsWith('PUT'))).toEqual([])
  })
  it('clear: files of a device that no longer exists do not bring the past back', async () => {
    const hub = new FakeHub()
    const old = await device(hub)
    await old.sync.connect(KEY); old.store.put('solve', solve(1)); await old.sync.sync()
    // "Delete all data" on that device, then the key again: the past comes back from the storage…
    await old.sync.disconnect(); await old.store.wipe()
    await old.sync.connect(KEY); await old.sync.sync()
    expect(old.store.all('solve').length).toBe(1)
    // …and the clearing removes it for good.
    await old.store.clear(); await old.sync.sync()
    const c = await device(hub)
    await c.sync.connect(KEY); await c.sync.sync()
    expect(ids(c.store)).toEqual([])
    expect(ids(old.store)).toEqual([])
  })
  it('clear on both devices at once, without a network: they agree', async () => {
    const hub = new FakeHub()
    const [a, b] = [await device(hub), await device(hub)]
    await a.sync.connect(KEY); await b.sync.connect(KEY)
    a.store.put('solve', solve(1)); await a.sync.sync(); await b.sync.sync()
    hub.offline = true
    await a.store.clear()
    const x = a.store.put('solve', solve(2)) // before the second clearing
    await b.store.clear()
    const y = b.store.put('solve', solve(3))
    expect(await a.sync.sync()).toBe(false)
    hub.offline = false
    for (const d of [a, b, a, b]) await d.sync.sync({ force: true })
    expect(ids(a.store)).toEqual([y.id])
    expect(ids(b.store)).toEqual([y.id])
    expect(a.store.get(x.id)).toBeUndefined()
  })
  it('turned off or wiped in the middle: the old run writes nothing more', async () => {
    const hub = new FakeHub()
    const b = await device(hub)
    await b.sync.connect(KEY); b.store.put('solve', solve(9)); await b.sync.sync()
    const a = await device(hub)
    await a.sync.connect(KEY)
    const run = a.sync.sync()
    await a.sync.disconnect()
    await a.store.wipe()
    expect(await run).toBe(false)
    await a.store.flush()
    expect(a.sync.status).toEqual({ state: 'off', error: null, lastSync: null })
    expect(a.store.everything()).toEqual([])
    expect(a.back.kv.sync).toBeUndefined()
    // Turning it on again works at once.
    expect(await a.sync.connect(KEY)).toBeNull()
    expect(await a.sync.sync()).toBe(true)
    expect(a.store.all('solve').length).toBe(1)
  })
  it('repeated server trouble: pauses grow up to half an hour', async () => {
    const hub = new FakeHub()
    const a = await device(hub)
    await a.sync.connect(KEY)
    const waits: number[] = []
    for (let i = 0; i < 6; i++) { hub.next = { status: 500 }; await a.sync.sync({ force: true }); waits.push(Math.round((a.sync.retryAt - clock) / 60_000)) }
    expect(waits).toEqual([2, 4, 8, 16, 30, 30])
  })
})
