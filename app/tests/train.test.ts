import { describe, expect, it } from 'vitest'
import { ollMask, isF2LSolved } from '../src/cube/check'
import { AUF, apply, normalizeRotation, solved } from '../src/cube/model'
import { caseScramble } from '../src/cube/scramble'
import { BY_SET, FOUNDATION, type AlgCase } from '../src/data/algs'
import { AT_ONCE, makeScheduler, memoryOf, pickRefresh, type Memory } from '../src/store/srs'

const DAY = 86_400_000

/** Finds the case on a cube without using the generator: only from what is visible. */
function recognise(state: string, set: AlgCase['set']): string[] {
  const s = normalizeRotation(state)
  const turns = AUF.map((a) => apply(s, a))
  if (set === 'OLL') return BY_SET.OLL.filter((c) => turns.some((t) => isF2LSolved(t) && ollMask(t) === ollMask(c.facelets))).map((c) => c.id)
  if (set === 'PLL')
    // The formula solves it after some turn of the top, up to a last turn.
    return BY_SET.PLL.filter((c) => turns.some((t) => AUF.some((a) => apply(apply(t, c.alg), a) === solved()))).map((c) => c.id)
  // For F2L the pair must be where the picture shows it, everything else below stays solved.
  return BY_SET.F2L.filter((c) => turns.some((t) => isF2LSolved(apply(t, c.alg)) && !isF2LSolved(t))).map((c) => c.id)
}

describe('recognition scrambles', () => {
  it.each(['OLL', 'PLL', 'F2L'] as const)('200 random checks: %s', async (set) => {
    const seen = new Set<string>()
    for (let i = 0; i < 200; i++) {
      const c = BY_SET[set][Math.floor(Math.random() * BY_SET[set].length)]!
      const scramble = await caseScramble(c)
      expect(recognise(apply(solved(), scramble), set)).toContain(c.id)
      expect(scramble.split(' ').length).toBeLessThanOrEqual(24)
      expect(scramble).toMatch(/^([URFDLB][2']? ?)+$/)
      seen.add(scramble)
    }
    // PLL has only 284 different states, so repeats are normal there.
    expect(seen.size).toBeGreaterThan(set === 'PLL' ? 110 : 190)
  }, 60000)
  it('200 random checks: foundation', async () => {
    for (let i = 0; i < 200; i++) {
      const c = FOUNDATION[i % 16]!
      expect(recognise(apply(solved(), await caseScramble(c)), c.set)).toEqual([c.id])
    }
  }, 60000)
})

describe('refresh', () => {
  it('good answers push the next check away, a miss brings it back', async () => {
    const s = await makeScheduler()
    const t0 = Date.UTC(2026, 0, 1)
    const one = memoryOf(s, [{ at: t0, rating: 3 }], t0)!
    const two = memoryOf(s, [{ at: t0, rating: 3 }, { at: one.due, rating: 3 }], one.due)!
    expect(one.due - t0).toBeGreaterThanOrEqual(DAY)
    expect(two.due - one.due).toBeGreaterThan(one.due - t0)
    const miss = memoryOf(s, [{ at: t0, rating: 3 }, { at: one.due, rating: 1 }], one.due)!
    expect(miss.due).toBeLessThan(two.due)
    expect(memoryOf(s, [{ at: t0, rating: 3 }], t0 + 60 * DAY)!.recall).toBeLessThan(one.recall)
    expect(memoryOf(s, [{ at: t0 }], t0)).toBeNull()
  })
  it('after a long break: ten at most, foundation first, the most forgotten first', () => {
    const mem = new Map<string, Memory>()
    BY_SET.PLL.forEach((c, i) => mem.set(c.id, { due: 0, recall: 0.3 + i * 0.02 }))
    BY_SET.OLL.forEach((c, i) => mem.set(c.id, { due: i % 2 ? 0 : 100, recall: 0.5 - i * 0.005 }))
    const list = pickRefresh(mem, new Map(), 50)
    expect(list.length).toBe(AT_ONCE)
    expect(list.every((c) => c.tier === 'base')).toBe(true)
    const recalls = list.map((c) => mem.get(c.id)!.recall)
    expect(recalls).toEqual([...recalls].sort((a, b) => a - b))
    expect(list.every((c) => mem.get(c.id)!.due <= 50)).toBe(true)
    expect(pickRefresh(new Map(), new Map([['pll-t', 'known'], ['pll-y', 'learning']]), 50).map((c) => c.id)).toEqual(['pll-t'])
  })
})
