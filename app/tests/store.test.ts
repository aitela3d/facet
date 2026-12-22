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
})

describe('store', () => {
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
