import raw from '../../../data/algorithms.json'
import type { SetName } from '../cube/check'

export interface L10n { ru: string; en: string }
export type Tier = 'base' | 'main' | 'rare'
export type TwoLookStep = 'oll-edges' | 'oll-corners' | 'pll-corners' | 'pll-edges'
export interface AlgCase {
  id: string
  set: SetName
  number: number
  name: L10n
  group: L10n
  order: number
  tier: Tier
  chance: string
  twoLook?: { step: TwoLookStep; chance: string }
  alg: string
  blocks: string[]
  moves: number
  setup: string
  facelets: string
  arrows?: [number, number][]
  corner?: { pos: [number, number, number]; whiteFaces: string }
  edge?: { pos: [number, number, number]; frontColorFaces: string }
}
export interface ExtraAlg { id: string; puzzle: '2x2' | '4x4'; name: L10n; alg: string; blocks: string[]; when: L10n }

export const CASES = (raw.cases as unknown as AlgCase[]).slice().sort((a, b) => a.order - b.order)
export const EXTRA = raw.extra as unknown as ExtraAlg[]
export const CASE_BY_ID: ReadonlyMap<string, AlgCase> = new Map(CASES.map((c) => [c.id, c]))
export const SETS: readonly SetName[] = ['F2L', 'OLL', 'PLL']
export const BY_SET: Record<SetName, AlgCase[]> = {
  F2L: CASES.filter((c) => c.set === 'F2L'),
  OLL: CASES.filter((c) => c.set === 'OLL'),
  PLL: CASES.filter((c) => c.set === 'PLL'),
}
/** The 16 two-look formulas. */
export const FOUNDATION = CASES.filter((c) => c.tier === 'base' && c.set !== 'F2L')
export const FOUNDATION_F2L = CASES.filter((c) => c.tier === 'base' && c.set === 'F2L')

export function chanceValue(f: string): number {
  const [a, b] = f.split('/').map(Number)
  return a! / b!
}
