import { describe, expect, it } from 'vitest'
import raw from '../../data/algorithms.json'
import { checkUserAlg, isAllSolved, isF2LSolved, isTopYellow, ollMask, reachesGoal } from '../src/cube/check'
import { AUF, allRotations, apply, geometry, invert, isSolved, mirror, normalizeRotation, solved } from '../src/cube/model'
import { BY_SET, CASES, EXTRA, FOUNDATION, chanceValue } from '../src/data/algs'

const S = solved()

describe('model', () => {
  it('basic group facts', () => {
    for (const m of ['R', 'U', 'F', 'D', 'L', 'B', 'M', 'E', 'S', 'x', 'y', 'z', 'r', 'u', 'f', 'd', 'l', 'b']) {
      expect(apply(S, `${m} ${m} ${m} ${m}`)).toBe(S)
      expect(apply(S, `${m} ${m}'`)).toBe(S)
      expect(apply(S, m)).not.toBe(S)
    }
    expect(apply(S, "R U R' U' ".repeat(6))).toBe(S)
    expect(apply(S, "R U R' U' ".repeat(3))).not.toBe(S)
    // Known identities between notations
    expect(apply(S, 'r')).toBe(apply(S, "R M'"))
    expect(apply(S, 'l')).toBe(apply(S, 'L M'))
    expect(apply(S, 'u')).toBe(apply(S, "U E'"))
    expect(apply(S, 'f')).toBe(apply(S, 'F S'))
    expect(apply(S, 'x')).toBe(apply(S, "R M' L'"))
    expect(apply(S, 'y')).toBe(apply(S, "U E' D'"))
    expect(apply(S, 'z')).toBe(apply(S, "F S B'"))
  })
  it('agrees with a hand-written R and U turn', () => {
    // After R the right column of F goes to U, U → B, B → D, D → F.
    const r = apply(S, 'R')
    expect(r.slice(0, 9)).toBe('UUFUUFUUF')
    expect(r.slice(18, 27)).toBe('FFDFFDFFD')
    expect(r.slice(45, 54)).toBe('UBBUBBUBB')
    // After U the front shows what was on the right.
    expect(apply(S, 'U').slice(18, 21)).toBe('RRR')
  })
  it('agrees with cubing.js on random sequences', async () => {
    const { cube3x3x3 } = await import('cubing/puzzles')
    const kp = await cube3x3x3.kpuzzle()
    const moves = ['R', "U'", 'F2', "r'", 'M', 'E', "S'", 'x', "y'", 'z2', 'D', "L'", 'B', 'f', "u'", 'd', "l", "b'"]
    let seed = 7
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n
    // Orders of permutations are the same in two independent models only if the moves mean the same thing.
    for (let i = 0; i < 40; i++) {
      const alg = Array.from({ length: 1 + rnd(5) }, () => moves[rnd(moves.length)]).join(' ')
      const t = kp.algToTransformation(alg)
      let a = t, b = apply(S, alg), order = 1
      while (!isSolved(b) || b !== S) { b = apply(b, alg); order++ }
      let k = 1
      while (!a.isIdentityTransformation() && k < 20000) { a = a.applyTransformation(t); k++ }
      // cubing.js also tracks centre twist, so its order may be a multiple of ours.
      expect(k % order).toBe(0)
      expect([1, 2, 4]).toContain(k / order)
    }
  })
})

describe('119 formulas', () => {
  it('has the expected composition', () => {
    expect(CASES.length).toBe(119)
    expect([BY_SET.F2L.length, BY_SET.OLL.length, BY_SET.PLL.length]).toEqual([41, 57, 21])
    expect(FOUNDATION.length).toBe(16)
    expect(new Set(CASES.map((c) => c.id)).size).toBe(119)
    for (const set of Object.values(BY_SET)) expect(set.map((c) => c.order)).toEqual(set.map((_, i) => i + 1))
  })
  it.each(CASES.map((c) => [c.id, c] as const))('%s', (_, c) => {
    expect(c.blocks.join(' ')).toBe(c.alg)
    expect(apply(S, c.setup)).toBe(c.facelets)
    const after = apply(c.facelets, c.alg)
    // Stricter than the app needs: no leftover rotation of the whole cube.
    expect(normalizeRotation(after)).toBe(after)
    expect(reachesGoal(c.set, c.facelets)).toBe(false)
    if (c.set === 'PLL') {
      expect(isF2LSolved(c.facelets) && isTopYellow(c.facelets)).toBe(true)
      expect(isAllSolved(after)).toBe(true)
    } else if (c.set === 'OLL') {
      expect(isF2LSolved(c.facelets)).toBe(true)
      expect(isF2LSolved(after) && isTopYellow(after)).toBe(true)
    } else expect(isF2LSolved(after)).toBe(true)
    expect(checkUserAlg(c.set, c.facelets, c.alg)).toBeNull()
    expect(checkUserAlg(c.set, c.facelets, c.alg + ' R')).not.toBeNull()
  })
  it('57 OLL cases are all different up to a turn of the top, and cover everything', () => {
    const keys = BY_SET.OLL.map((c) => AUF.map((a) => ollMask(apply(c.facelets, a))).sort()[0])
    expect(new Set(keys).size).toBe(57)
    const all = BY_SET.OLL.reduce((n, c) => n + new Set(AUF.map((a) => ollMask(apply(c.facelets, a)))).size, 0)
    expect(all).toBe(27 * 8 - 1)
    for (const c of BY_SET.OLL)
      expect(chanceValue(c.chance)).toBeCloseTo(new Set(AUF.map((a) => ollMask(apply(c.facelets, a)))).size / 216, 9)
  })
  it('21 PLL cases are all different up to a turn of the top, and cover everything', () => {
    const orbit = (s: string) => {
      const out = new Set<string>()
      for (const y of ['', 'y', 'y2', "y'"]) for (const a of AUF) {
        // Same case seen from another side: turn the cube and rename the side colours back.
        const t = apply(apply(s, a), y)
        const map: Record<string, string> = { U: 'U', D: 'D', [t[13]!]: 'R', [t[22]!]: 'F', [t[40]!]: 'L', [t[49]!]: 'B' }
        out.add(t.split('').map((x) => map[x]!).join(''))
      }
      return out
    }
    const orbits = BY_SET.PLL.map((c) => orbit(c.facelets))
    expect(new Set(orbits.map((o) => [...o].sort()[0])).size).toBe(21)
    expect(orbits.reduce((n, o) => n + o.size, 0)).toBe(288 - 4)
    BY_SET.PLL.forEach((c, i) => expect(chanceValue(c.chance)).toBeCloseTo(orbits[i]!.size / 288, 9))
  })
  it('PLL arrows match the pieces that really move', () => {
    const g = geometry(3)
    const at = (i: number) => g.stickers.map((s, k) => (s.pos.join() === g.stickers[i]!.pos.join() ? k : -1)).filter((k) => k >= 0)
    const piece = (s: string, i: number) => at(i).map((k) => s[k]).sort().join('')
    for (const c of BY_SET.PLL) {
      const expected: string[] = []
      for (let from = 0; from < 9; from++) for (let to = 0; to < 9; to++)
        if (from !== to && from !== 4 && to !== 4 && piece(c.facelets, from) === piece(S, to)) expected.push(`${from}-${to}`)
      expect(c.arrows!.map((a) => a.join('-')).sort()).toEqual(expected.sort())
    }
  })
  it('41 F2L cases are different, and the positions of the pair are right', () => {
    expect(new Set(BY_SET.F2L.map((c) => JSON.stringify([c.corner, c.edge]))).size).toBe(41)
    const g = geometry(3)
    const colours = (s: string, p: readonly number[]) =>
      g.stickers.map((k, i) => (k.pos.every((v, a) => v === p[a]! * 2) ? s[i] : '')).filter(Boolean).sort().join('')
    for (const c of BY_SET.F2L) {
      expect(colours(c.facelets, c.corner!.pos)).toBe('DFR')
      expect(colours(c.facelets, c.edge!.pos)).toBe('FR')
    }
  })
  it('mirrored F2L formulas solve the front-left slot', () => {
    for (const c of BY_SET.F2L) {
      const m = mirror(c.alg)
      const start = apply(S, invert(m))
      expect(isF2LSolved(apply(start, m))).toBe(true)
      // Only the front-left slot and the top are touched.
      const g = geometry(3)
      g.stickers.forEach((k, i) => {
        const slot = k.pos[0] === -2 && k.pos[2] === 2 && k.pos[1] <= 0
        if (k.pos[1] < 2 && !slot) expect(start[i]).toBe(k.face)
      })
      expect(mirror(m)).toBe(c.alg)
    }
  })
})

describe('extra formulas', () => {
  const alg = (id: string) => EXTRA.find((e) => e.id === id)!.alg
  it('blocks join into the formula', () => {
    expect(EXTRA.length).toBe((raw.extra as unknown[]).length)
    for (const e of EXTRA) expect(e.blocks.join(' ')).toBe(e.alg)
  })
  const g2 = geometry(2)
  /** Corner id → [position, twist reference] by looking for the colours of each corner. */
  const corner = (s: string, pos: readonly number[]) =>
    g2.stickers.map((k, i) => (k.pos.join() === pos.join() ? s[i] : '')).filter(Boolean).sort().join('')
  const TOP: number[][] = [[-1, 1, -1], [1, 1, -1], [-1, 1, 1], [1, 1, 1]]
  it('2×2: T swaps two neighbours on the right, Y swaps a diagonal', () => {
    const s2 = solved(2)
    const moved = (a: string) => TOP.filter((p) => corner(apply(s2, a, 2), p) !== corner(s2, p))
    expect(moved(alg('222-t'))).toEqual([[1, 1, -1], [1, 1, 1]])
    const y = moved(alg('222-y'))
    expect(y.length).toBe(2)
    expect(y[0]![0] !== y[1]![0] && y[0]![2] !== y[1]![2]).toBe(true)
    for (const id of ['222-t', '222-y']) expect(apply(s2, alg(id), 2).slice(0, 4)).toBe('UUUU')
    for (const id of ['222-t', '222-y', '222-sune']) expect(apply(s2, alg(id), 2).slice(12, 16)).toBe('DDDD')
  })
  it('2×2: the lesson rule turns the top yellow in at most three Sunes', () => {
    const s2 = solved(2)
    const sune = alg('222-sune')
    const seen = new Set<string>()
    const queue = [s2]
    const mask = (s: string) => s.split('').map((c) => (c === 'U' ? 'U' : '.')).join('')
    const states: string[] = []
    while (queue.length) {
      const s = queue.pop()!
      if (seen.has(mask(s))) continue
      seen.add(mask(s))
      states.push(s)
      for (const a of ['U', sune, invert(sune)]) queue.push(apply(s, a, 2))
    }
    expect(states.length).toBe(27)
    // indexes: U face 0..3 (2 = front-left), L face 16..19 (17 = its top right, next to front), F face 8..11 (8 = top left)
    const ready = (s: string) => {
      const n = s.slice(0, 4).split('').filter((c) => c === 'U').length
      if (n === 1) return s[2] === 'U'
      if (n === 0) return s[17] === 'U'
      return s[8] === 'U'
    }
    for (const start of states) {
      let s = start, k = 0
      while (s.slice(0, 4) !== 'UUUU') {
        const turned = AUF.map((a) => apply(s, a, 2)).find(ready)
        expect(turned).toBeDefined()
        s = apply(turned!, sune, 2)
        expect(++k).toBeLessThanOrEqual(3)
      }
    }
  })

  const g4 = geometry(4)
  const s4 = solved(4)
  const at4 = (s: string, p: readonly number[]) => g4.stickers.map((k, i) => (k.pos.join() === p.join() ? `${k.face}${s[i]}` : '')).filter(Boolean).join('')
  const kind = (p: readonly number[]) => p.filter((v) => Math.abs(v) === 3).length
  const cubies = [...new Set(g4.stickers.map((k) => k.pos.join()))].map((k) => k.split(',').map(Number))
  const changed = (s: string, k: number) => cubies.filter((p) => kind(p) === k && at4(s, p) !== at4(s4, p))
  const upright = (s: string) => allRotations(s, 4).sort((a, b) => diff(a) - diff(b))[0]!
  const diff = (s: string) => s.split('').filter((c, i) => c !== s4[i]).length
  it('4×4: OLL parity turns over exactly one whole edge, first two layers stay', () => {
    const s = upright(apply(s4, alg('444-oll-parity'), 4))
    expect(changed(s, 1)).toEqual([])
    expect(cubies.filter((p) => at4(s, p) !== at4(s4, p)).every((p) => p[1] === 3)).toBe(true)
    const notUp = changed(s, 2).filter((p) => !at4(s, p).startsWith('UU'))
    expect(notUp).toEqual([[-1, 3, 3], [1, 3, 3]])
    // Every edge on top is still made of two equal halves.
    const cols = (p: number[]) => at4(s, p).replace(/[A-Z]([A-Z])/g, '$1').split('').sort().join('')
    for (const [a, b] of [[[-1, 3, 3], [1, 3, 3]], [[-1, 3, -3], [1, 3, -3]], [[3, 3, -1], [3, 3, 1]], [[-3, 3, -1], [-3, 3, 1]]] as number[][][])
      expect(cols(a!)).toBe(cols(b!))
  })
  it('4×4: PLL parity swaps two opposite whole edges, up to a turn of the top', () => {
    const s = apply(upright(apply(s4, alg('444-pll-parity'), 4)), 'U2', 4)
    const all = cubies.filter((p) => at4(s, p) !== at4(s4, p))
    expect(all).toEqual([[-1, 3, -3], [1, 3, -3], [-1, 3, 3], [1, 3, 3]])
    expect(all.every((p) => at4(s, p).startsWith('UU'))).toBe(true)
  })
  it('4×4: edge pairing keeps centres and joins the front halves', () => {
    const before = apply(s4, invert(alg('444-pair')), 4)
    expect(changed(before, 1)).toEqual([])
    const flip = apply(s4, alg('444-flip'), 4)
    expect(changed(flip, 1)).toEqual([])
    // The front-right edge is turned over in place.
    const fr = (y: number) => at4(flip, [3, y, 3])
    expect([fr(1), fr(-1)]).toEqual(['RFFR', 'RFFR'])
    // Halves of the same edge stand front-left and front-right at the same height before pairing.
    const cols = (p: number[]) => at4(before, p).replace(/[A-Z]([A-Z])/g, '$1').split('').sort().join('')
    const pairs = [1, -1].filter((y) => cols([3, y, 3]) === cols([-3, y, 3]))
    expect(pairs.length).toBeGreaterThan(0)
  })
})
