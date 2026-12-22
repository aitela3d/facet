import { DefaultScheduler, Rating as Grade } from 'ts-fsrs'
import { FOUNDATION, CASE_BY_ID, type AlgCase } from '../data/algs'
import type { Attempt, Rating, Status } from './types'

const GRADE = { 1: Grade.Again, 2: Grade.Hard, 3: Grade.Good } as const
export const AT_ONCE = 10

export interface Memory { due: number; recall: number }
export type Scheduler = Awaited<ReturnType<typeof makeScheduler>>
/** Whole days only: the app may be opened once a week or once a month. */
export const makeScheduler = () => DefaultScheduler({ version: 'FSRS-6', enableShortTerm: false, enableFuzz: false, desiredRetention: 0.9 })

let ready: Promise<Scheduler> | null = null
export const scheduler = () => (ready ??= makeScheduler())

/** Memory is always derived from the answers, so two devices can never disagree about it. */
export function memoryOf(s: Scheduler, answers: readonly Pick<Attempt, 'at' | 'rating'>[], now: number): Memory | null {
  let card: ReturnType<Scheduler['newCard']> | null = null
  let last = 1 // the library rejects the zero date
  for (const a of answers) {
    if (!a.rating) continue
    const at = new Date(Math.max(a.at, last))
    card ??= s.newCard({ now: at })
    card = s.review({ card, grade: GRADE[a.rating as Rating], now: at }).card
    last = at.getTime()
  }
  if (!card) return null
  const days = Math.max(0, s.chrono.difference(new Date(last), new Date(now)))
  return { due: card.dueAt.getTime(), recall: s.model.forgettingCurve(card, days) }
}

const baseIds = new Set(FOUNDATION.map((c) => c.id))

/** What to refresh now: foundation first, the most forgotten first, never more than ten. */
export function pickRefresh(memory: ReadonlyMap<string, Memory>, status: ReadonlyMap<string, Status>, now: number): AlgCase[] {
  const list: { c: AlgCase; base: boolean; recall: number }[] = []
  for (const [id, m] of memory) {
    const c = CASE_BY_ID.get(id)
    if (c && m.due <= now) list.push({ c, base: baseIds.has(id), recall: m.recall })
  }
  for (const [id, st] of status) {
    const c = CASE_BY_ID.get(id)
    // Marked as known but never checked: after the ones that are certainly fading.
    if (c && st === 'known' && !memory.has(id)) list.push({ c, base: baseIds.has(id), recall: 1 })
  }
  return list.sort((a, b) => Number(b.base) - Number(a.base) || a.recall - b.recall || a.c.order - b.c.order).slice(0, AT_ONCE).map((x) => x.c)
}
