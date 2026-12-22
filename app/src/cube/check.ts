import { AUF, AlgError, apply, geometry, normalizeRotation, type State } from './model'

export type SetName = 'F2L' | 'OLL' | 'PLL'

const g3 = geometry(3)
const F2L_STICKERS = g3.stickers.map((s, i) => (s.pos[1] < 2 ? i : -1)).filter((i) => i >= 0)
const TARGET = g3.stickers.map((s) => s.face)

export const isF2LSolved = (s: State): boolean => F2L_STICKERS.every((i) => s[i] === TARGET[i])
export const isTopYellow = (s: State): boolean => /^U{9}/.test(s)
export const isAllSolved = (s: State): boolean => s === TARGET.join('')
const upToAuf = (s: State, ok: (s: State) => boolean) => AUF.some((a) => ok(apply(s, a)))

/** True when the goal of the given set is reached. The last turn of the top is ignored for PLL. */
export function reachesGoal(set: SetName, state: State): boolean {
  const s = normalizeRotation(state)
  if (set === 'F2L') return isF2LSolved(s)
  if (set === 'OLL') return isF2LSolved(s) && isTopYellow(s)
  return upToAuf(s, isAllSolved)
}

export type AlgProblem = { kind: 'empty' } | { kind: 'token'; token: string } | { kind: 'too-long' } | { kind: 'f2l' } | { kind: 'goal' }

/** Checks a formula typed by the user against a case. null = it solves the case. */
export function checkUserAlg(set: SetName, facelets: State, alg: string): AlgProblem | null {
  if (!alg.trim()) return { kind: 'empty' }
  if (alg.length > 400) return { kind: 'too-long' }
  let after: State
  try {
    after = apply(facelets, alg)
  } catch (e) {
    if (e instanceof AlgError) return { kind: 'token', token: e.token }
    throw e
  }
  if (reachesGoal(set, after)) return null
  return set !== 'F2L' && !isF2LSolved(normalizeRotation(after)) ? { kind: 'f2l' } : { kind: 'goal' }
}

/** Which stickers of the top layer are yellow, as a string that identifies an OLL case. */
export const ollMask = (s: State): string => g3.stickers.map((k, i) => (k.pos[1] === 2 ? (s[i] === 'U' ? '1' : '0') : '')).join('')
