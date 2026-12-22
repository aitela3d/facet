import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { IdbBackend, MacBackend, MemoryBackend, type Backend } from '../src/store/backend'
import { NewerDataError, Store } from '../src/store/store'
import { isRec, newer, type Solve } from '../src/store/types'

const solve = (at: number, ms = 20000): Solve => ({ at, ms, penalty: 0, scramble: "R U R'" })
const macFiles = () => {
  const files: Record<string, string> = {}
  const calls: string[] = []
  const call = async (op: string, a: Record<string, unknown> = {}) => {
    calls.push(op)
    if (op === 'load') return { ...files }
    if (op === 'write') for (const [n, c] of a.files as [string, string][]) files[n] = c
    if (op === 'remove') for (const n of a.names as string[]) delete files[n]
    return true
  }
  return { files, calls, make: () => new MacBackend(call as never) }
}

let n = 0
const kinds: [string, () => () => Backend][] = [
  ['browser', () => { const name = `t${n++}`; return () => new IdbBackend(name) }],
  ['mac', () => macFiles().make],
  ['memory', () => { const b = new MemoryBackend(); return () => b }],
]
describe.each(kinds)('storage: %s', (_, kind) => {
  it('keeps everything after a restart', async () => {
    const make = kind()
    const a = new Store(make())
    await a.init()
    const r = a.put('solve', { ...solve(1000), note: 'привет' })
    a.put('solve', solve(Date.UTC(2026, 11, 5)))
    a.put('status', { caseId: 'pll-t', status: 'known' }, 'status:pll-t')
    a.patch<'solve'>(r.id, { penalty: 2 })
    expect(await a.flush()).toBe(true)
    const b = new Store(make())
    await b.init()
    expect(b.deviceId).toBe(a.deviceId)
    expect(b.all('solve').length).toBe(2)
    expect(b.get<'solve'>(r.id)!.payload).toEqual({ ...solve(1000), note: 'привет', penalty: 2 })
    expect(b.dirtyMonths().length).toBeGreaterThan(0)
    b.setDeleted(r.id, true)
    expect(b.all('solve').length).toBe(1)
    b.setDeleted(r.id, false)
    expect(b.get<'solve'>(r.id)!.payload.note).toBe('привет')
  })
  it('wipe clears the data and becomes a new device', async () => {
    const make = kind()
    const a = new Store(make())
    await a.init()
    const id = a.deviceId
    a.put('solve', solve(1))
    await a.wipe()
    const b = new Store(make())
    await b.init()
    expect(b.everything()).toEqual([])
    expect(b.deviceId).not.toBe(id)
  })
  it('clear removes the results and keeps the rest; it holds after a restart', async () => {
    const make = kind()
    const a = new Store(make())
    await a.init()
    const id = a.deviceId
    for (let i = 0; i < 5; i++) a.put('solve', solve(Date.UTC(2026, i, 5)))
    a.put('attempt', { at: 1, caseId: 'pll-t', mode: 'speed', ms: 900 })
    a.put('exam', { at: 1, kind: 'x', score: 1, total: 2 })
    a.put('status', { caseId: 'pll-t', status: 'known' }, 'status:pll-t')
    a.put('alg', { caseId: 'pll-t', alg: 'R U' }, 'alg:pll-t')
    a.put('setting', { key: 'goal', value: 25 }, 'setting:goal')
    a.setKv({ sync: { repo: 'me/x' } })
    await a.clear()
    const fresh = a.put('status', { caseId: 'pll-t', status: 'learning' }, 'status:pll-t')
    expect(await a.flush()).toBe(true)
    const b = new Store(make())
    await b.init()
    for (const s of [a, b]) {
      expect(s.everything().map((r) => r.id).sort()).toEqual(['alg:pll-t', 'setting:cleared', 'setting:goal', 'status:pll-t'])
      expect(s.get('status:pll-t')!.payload).toEqual(fresh.payload)
    }
    expect(b.deviceId).toBe(id)
    expect(b.getKv('sync')).toEqual({ repo: 'me/x' })
  })
})

describe('store', () => {
  it('clearing makes a copy first; a failed one is finished later and loses nothing new', async () => {
    const f = macFiles()
    let broken = ''
    const back = new MacBackend((async (op: string, a: Record<string, unknown> = {}) => {
      if (op === broken) throw new Error('disk full')
      f.calls.push(op)
      if (op === 'load') return { ...f.files }
      if (op === 'write') for (const [n, c] of a.files as [string, string][]) f.files[n] = c
      return true
    }) as never)
    const s = new Store(back)
    await s.init()
    s.put('solve', solve(1)); await s.flush()
    broken = 'backup'
    const before = { ...f.files }
    await expect(s.clear()).rejects.toThrow()
    expect(f.files).toEqual(before) // no copy, no clearing
    const late = s.put('solve', solve(2))
    broken = 'write'
    expect(await s.flush()).toBe(false)
    broken = ''
    f.calls.length = 0
    expect(await s.flush()).toBe(true)
    expect(f.calls.includes('backup')).toBe(false) // one copy is enough
    const again = new Store(f.make())
    await again.init()
    expect(again.all('solve').map((r) => r.id)).toEqual([late.id])
  })
  it('stopped in the middle of clearing: finished at the next start, sync does not read everything again', async () => {
    const back = new MemoryBackend()
    const s = new Store(back)
    await s.init()
    const r = s.put('solve', solve(1)); await s.flush()
    s.setKv({ sync: { repo: 'x', etag: 'e', shas: { a: '1' } } })
    const drop = back.drop.bind(back)
    back.drop = async () => { throw new Error('power off') }
    await expect(s.clear()).rejects.toThrow()
    expect(back.records.has(r.id)).toBe(true)
    back.drop = drop
    const next = new Store(back)
    await next.init()
    expect(next.all('solve')).toEqual([])
    expect(await next.flush()).toBe(true)
    expect(back.records.has(r.id)).toBe(false)
    expect((next.getKv('sync') as { etag: string }).etag).toBe('e')
    expect(next.dirtyMonths().length).toBe(1)
  })
  it('export, clear, import gives the results back; the file itself never clears anything', async () => {
    const s = new Store(new MemoryBackend())
    await s.init()
    await s.clear()
    for (let i = 0; i < 20; i++) s.put('solve', solve(i * 86_400_000))
    const file = JSON.parse(JSON.stringify(s.everything())) as unknown[]
    await s.clear()
    const mine = s.put('solve', solve(7))
    expect(s.merge(file, { own: true })).toBe(20)
    expect(s.all('solve').length).toBe(21)
    expect(s.merge(file, { own: true })).toBe(0)
    const other = new Store(new MemoryBackend())
    await other.init()
    other.put('solve', solve(3))
    other.merge(file, { own: true })
    expect(other.all('solve').length).toBe(21)
    expect(s.get(mine.id)).toBeDefined()
  })
  it('a record from a clock that runs ahead is cleared too, a new one with a slow clock stays', async () => {
    let now = 5000
    const s = new Store(new MemoryBackend(), () => now)
    await s.init()
    s.merge([{ id: 'future', type: 'solve', updatedAt: 9_000_000, deleted: false, dev: 'other', payload: solve(1) }])
    await s.clear()
    expect(s.all('solve')).toEqual([])
    now = 4000
    const r = s.put('solve', solve(2))
    await s.clear()
    expect(s.get(r.id)).toBeUndefined()
    const kept = s.put('solve', solve(3))
    expect(s.all('solve').map((x) => x.id)).toEqual([kept.id])
  })
  it('a failed write is kept and repeated', async () => {
    const back = new MemoryBackend()
    const s = new Store(back)
    await s.init()
    await s.flush()
    back.fail = true
    const r = s.put('solve', solve(1))
    expect(await s.flush()).toBe(false)
    expect(s.saveError).toBe(true)
    s.patch<'solve'>(r.id, { penalty: 'DNF' })
    back.fail = false
    expect(await s.flush()).toBe(true)
    expect(s.saveError).toBe(false)
    expect((back.records.get(r.id)!.payload as Solve).penalty).toBe('DNF')
  })
  it('does not touch data of a newer version', async () => {
    const back = new MemoryBackend()
    back.kv = { schema: 99 }
    await expect(new Store(back).init()).rejects.toBeInstanceOf(NewerDataError)
    expect(back.kv).toEqual({ schema: 99 })
  })
  it('an edit is always newer than what it replaces, even with a slow clock', async () => {
    let now = 1000
    const s = new Store(new MemoryBackend(), () => now)
    await s.init()
    const r = s.put('solve', solve(1))
    now = 500
    s.patch<'solve'>(r.id, { penalty: 2 })
    expect(s.get(r.id)!.updatedAt).toBe(1001)
  })
  it('export, wipe, import gives everything back', async () => {
    const s = new Store(new MemoryBackend())
    await s.init()
    for (let i = 0; i < 50; i++) s.put('solve', solve(i * 86_400_000))
    s.setDeleted(s.all('solve')[3]!.id, true)
    const strip = (x: Store) => x.everything().map(({ dev: _d, ...r }) => r).sort((a, b) => (a.id < b.id ? -1 : 1))
    const before = strip(s)
    const file = JSON.parse(JSON.stringify(s.everything())) as unknown[]
    await s.wipe()
    expect(s.everything().length).toBe(0)
    expect(s.merge(file, { own: true })).toBe(50)
    expect(strip(s)).toEqual(before)
    expect(s.merge(file, { own: true })).toBe(0)
    expect(s.dirtyMonths().length).toBeGreaterThan(0)
  })
  it('rejects malformed records', () => {
    const good = { id: 'a', type: 'solve', updatedAt: 1, deleted: false, dev: 'd', payload: solve(1) }
    expect(isRec(good)).toBe(true)
    for (const bad of [null, 1, {}, { ...good, type: 'x' }, { ...good, payload: { at: 1 } }, { ...good, updatedAt: 'now' }, { ...good, payload: { ...solve(1), ms: -5 } }, { ...good, payload: { ...solve(1), penalty: 7 } }])
      expect(isRec(bad)).toBe(false)
  })
  it('the winner does not depend on the order', () => {
    const a = { id: 'a', type: 'solve' as const, updatedAt: 5, deleted: false, dev: 'one', payload: solve(1) }
    const b = { ...a, dev: 'two' }
    expect(newer(a, b)).toBe(newer(b, a))
    expect(newer(a, { ...b, updatedAt: 6 }).updatedAt).toBe(6)
  })
  it('a record and its "to be sent" mark are saved in one step', async () => {
    const back = new MemoryBackend()
    const s = new Store(back)
    await s.init(); await s.flush()
    const calls: { recs: number; marks: number }[] = []
    const save = back.save.bind(back)
    back.save = async (recs, kv) => { calls.push({ recs: recs.length, marks: Object.keys(kv).filter((k) => k.startsWith('dirty:')).length }); await save(recs, kv) }
    s.put('solve', { at: 1, ms: 1000, penalty: 0, scramble: 'R' })
    await s.flush()
    expect(calls).toEqual([{ recs: 1, marks: 1 }])
  })
})
