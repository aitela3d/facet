import { useRef, useSyncExternalStore } from 'react'
import { isMacApp } from '../platform'
import { CASES, CASE_BY_ID, FOUNDATION, type AlgCase } from '../data/algs'
import { IdbBackend, MacBackend } from './backend'
import { Store } from './store'
import { toCs } from './stats'
import type { Attempt, Mode, Rec, RecType, Solve, Status } from './types'

export const store = new Store(isMacApp ? new MacBackend() : new IdbBackend())

/** Recomputes only when one of the given record types has changed. */
export function cached<T>(types: (RecType | 'kv')[], make: () => T): () => T {
  let rev = ''
  let value: T
  return () => {
    const now = store.revOf(...types)
    if (now !== rev) { value = make(); rev = now }
    return value
  }
}
export function useStore<T>(select: () => T): T {
  const last = useRef<{ rev: number; f: () => T; v: T } | null>(null)
  const get = () => {
    if (last.current && last.current.rev === store.rev && last.current.f === select) return last.current.v
    const v = select()
    last.current = { rev: store.rev, f: select, v }
    return v
  }
  return useSyncExternalStore(store.subscribe, get, get)
}

/** All solves, oldest first. */
export const solves = cached(['solve'], () => store.all('solve').sort((a, b) => a.payload.at - b.payload.at || (a.id < b.id ? -1 : 1)))
export const solveCs = cached(['solve'], () => solves().map((r) => toCs(r.payload)))
export const useSolves = (): Rec<'solve'>[] => useStore(solves)

export const attempts = cached(['attempt'], () => {
  const byCase = new Map<string, Record<Mode, Rec<'attempt'>[]>>()
  for (const r of store.all('attempt').sort((a, b) => a.payload.at - b.payload.at)) {
    let m = byCase.get(r.payload.caseId)
    if (!m) byCase.set(r.payload.caseId, (m = { speed: [], recog: [] }))
    m[r.payload.mode].push(r)
  }
  return byCase
})
const NONE: Record<Mode, Rec<'attempt'>[]> = { speed: [], recog: [] }
export const attemptsOf = (id: string) => attempts().get(id) ?? NONE

export const statuses = cached(['status'], () => new Map(store.all('status').map((r) => [r.payload.caseId, r.payload.status])))
export const statusOf = (id: string): Status => statuses().get(id) ?? 'new'
export const setStatus = (caseId: string, status: Status) => store.put('status', { caseId, status }, `status:${caseId}`)

export const customAlgs = cached(['alg'], () => new Map(store.all('alg').flatMap((r) => (r.payload.alg ? [[r.payload.caseId, r.payload.alg] as const] : []))))
export const setCustomAlg = (caseId: string, alg: string | null) => store.put('alg', { caseId, alg }, `alg:${caseId}`)
/** The formula as the user sees it: their own replacement or the original. */
export function algOf(c: AlgCase): { alg: string; blocks: string[]; custom: boolean } {
  const own = customAlgs().get(c.id)
  return own ? { alg: own, blocks: [own], custom: true } : { alg: c.alg, blocks: c.blocks, custom: false }
}

/** Options that follow the user to every device. */
export interface Shared { goal: number; srs: boolean }
const SHARED: Shared = { goal: 30, srs: true }
export const shared = cached(['setting'], (): Shared => {
  const m = new Map(store.all('setting').map((r) => [r.payload.key, r.payload.value]))
  const goal = m.get('goal')
  return { goal: typeof goal === 'number' && goal >= 3 && goal <= 600 ? goal : SHARED.goal, srs: m.get('srs') !== false }
})
export const setShared = <K extends keyof Shared>(key: K, value: Shared[K]) => store.put('setting', { key, value }, `setting:${key}`)

export const addSolve = (s: Solve) => store.put('solve', s)
export const addAttempt = (a: Attempt) => store.put('attempt', a)

export const learnedOf = (list: readonly AlgCase[]): number => list.filter((c) => statusOf(c.id) === 'known').length

export type TrainSet = 'base' | 'learning' | 'F2L' | 'OLL' | 'PLL' | 'pick'
export function casesOf(set: TrainSet, picked: readonly string[] = []): AlgCase[] {
  switch (set) {
    case 'base': return FOUNDATION
    case 'learning': return CASES.filter((c) => statusOf(c.id) === 'learning')
    case 'pick': return picked.flatMap((id) => CASE_BY_ID.get(id) ?? [])
    default: return CASES.filter((c) => c.set === set)
  }
}
