import { randomScrambleForEvent } from 'cubing/scramble'
import { cube3x3x3 } from 'cubing/puzzles'
import { experimentalSolve3x3x3IgnoringCenters, setSearchDebug } from 'cubing/search'
import { BY_SET, chanceValue, type AlgCase } from '../data/algs'
import { AUF, invert } from './model'

// Our bundler keeps worker files under their own names, so this way of starting workers is right at the first try.
setSearchDebug({ prioritizeEsbuildWorkaroundForWorkerInstantiation: typeof window !== 'undefined', logPerf: false } as Parameters<typeof setSearchDebug>[0])

export type Event = '333' | '222' | '444'
export const randomScramble = async (event: Event): Promise<string> => (await randomScrambleForEvent(event)).toString()

/* ---- A ready supply, so that a scramble is there at once ---- */
const STOCK = 5
const stock: Promise<string>[] = []
export function refillStock() {
  while (stock.length < STOCK) {
    const p = randomScramble('333')
    p.catch(() => { const i = stock.indexOf(p); if (i >= 0) stock.splice(i, 1) })
    stock.push(p)
  }
}
export function nextScramble(): Promise<string> {
  refillStock()
  const p = stock.shift()!
  refillStock()
  return p
}

/* ---- Recognition: a random state that contains the wanted case ---- */

type Rnd = () => number
const pick = <T>(xs: readonly T[], rnd: Rnd): T => xs[Math.floor(rnd() * xs.length)]!

function weighted(cases: readonly AlgCase[], rnd: Rnd): AlgCase | null {
  let x = rnd()
  for (const c of cases) if ((x -= chanceValue(c.chance)) < 0) return c
  return null // the already solved case takes the rest
}

/** Uniformly random permutation of the last layer: a random PLL case between two random turns of the top. */
const randomPermutation = (rnd: Rnd) => [pick(AUF, rnd), weighted(BY_SET.PLL, rnd)?.setup ?? '', pick(AUF, rnd)]

/** Moves that build a random cube with this case on it. Not shown to the user: they would give the answer away. */
export function hiddenSetup(c: AlgCase, rnd: Rnd = Math.random): string {
  const parts = randomPermutation(rnd)
  if (c.set === 'PLL') parts.splice(0, parts.length, pick(AUF, rnd))
  if (c.set === 'F2L') parts.push(weighted(BY_SET.OLL, rnd)?.setup ?? '', pick(AUF, rnd))
  parts.push(c.setup, pick(AUF, rnd))
  return parts.filter(Boolean).join(' ')
}

/** A scramble for a solved cube held yellow up, green in front. It is a solution of the state, read backwards. */
export async function caseScramble(c: AlgCase, rnd: Rnd = Math.random): Promise<string> {
  const kp = await cube3x3x3.kpuzzle()
  const solution = await experimentalSolve3x3x3IgnoringCenters(kp.defaultPattern().applyAlg(hiddenSetup(c, rnd)))
  return invert(solution.toString())
}
