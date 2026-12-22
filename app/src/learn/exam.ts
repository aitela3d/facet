import { BY_SET, CASES, FOUNDATION, type AlgCase } from '../data/algs'

export type MoveLevel = 'basic' | 'wide' | 'all'
export type AlgLevel = 'base' | 'PLL' | 'OLL' | 'known'
export const MOVE_LEVELS: readonly MoveLevel[] = ['basic', 'wide', 'all']
export const ALG_LEVELS: readonly AlgLevel[] = ['base', 'PLL', 'OLL', 'known']
export const EXAM_SIZE = 20

/** `ask` is what is shown; the other side is what has to be chosen. */
export interface Question { id: string; ask: 'picture' | 'text'; answer: string; options: string[] }

type Rnd = () => number
export function shuffled<T>(xs: readonly T[], rnd: Rnd = Math.random): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!] }
  return a
}

const turns = (letters: string) => letters.split('').flatMap((l) => [l, `${l}'`, `${l}2`])
export const MOVE_POOL: Record<MoveLevel, string[]> = {
  basic: turns('RLUDFB'),
  wide: turns('rludfbMES'),
  all: turns('RLUDFBrludfbMESxyz'),
}

/** Takes from the pool in rounds, so nothing repeats before everything has been asked. */
function draw<T>(pool: readonly T[], n: number, rnd: Rnd): T[] {
  const out: T[] = []
  while (out.length < n) out.push(...shuffled(pool, rnd))
  return out.slice(0, n)
}

/** Wrong answers that are easy to confuse: the same letter first, then the opposite and the wide one. */
const FAMILY = ['RrMLlx', 'UuEDdy', 'FfSBbz']
export function moveQuestions(level: MoveLevel, rnd: Rnd = Math.random): Question[] {
  const pool = MOVE_POOL[level]
  return draw(pool, EXAM_SIZE, rnd).map((m, i) => {
    const l = m[0]!
    const family = FAMILY.find((f) => f.includes(l))!
    const same = shuffled(pool.filter((x) => x !== m && x[0] === l), rnd)
    const near = shuffled(pool.filter((x) => x[0] !== l && family.includes(x[0]!)), rnd)
    const far = shuffled(pool.filter((x) => !family.includes(x[0]!)), rnd)
    const wrong = [same[0]!, near[0]!, ...shuffled([same[1]!, near[1]!, far[0]!].filter(Boolean), rnd)].slice(0, 3)
    return { id: `${i}`, ask: i % 2 ? 'text' : 'picture', answer: m, options: shuffled([m, ...wrong], rnd) }
  })
}

export function algPool(level: AlgLevel, known: (id: string) => boolean): AlgCase[] {
  if (level === 'base') return FOUNDATION
  if (level === 'known') return CASES.filter((c) => known(c.id))
  return BY_SET[level]
}
/** Options are taken from the same set, cases of the same shape first. */
export function algQuestions(pool: readonly AlgCase[], rnd: Rnd = Math.random): Question[] {
  return draw(pool, Math.min(EXAM_SIZE, Math.max(pool.length, 4)), rnd).map((c, i) => {
    const others = BY_SET[c.set].filter((x) => x !== c)
    const alike = shuffled(others.filter((x) => x.group.en === c.group.en), rnd)
    const same = shuffled(pool.filter((x) => x !== c && x.set === c.set && x.group.en !== c.group.en), rnd)
    const rest = shuffled(others.filter((x) => x.group.en !== c.group.en && !pool.includes(x)), rnd)
    const wrong = [...alike.slice(0, 2), ...same, ...rest].slice(0, 3)
    return { id: `${i}`, ask: i % 2 ? 'text' : 'picture', answer: c.id, options: shuffled([c.id, ...wrong.map((x) => x.id)], rnd) }
  })
}
