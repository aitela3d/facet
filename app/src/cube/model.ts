/**
 * N×N×N cube as 6·N² stickers in URFDLB order, each face row by row (Kociemba layout).
 * A state is an array where state[i] is the colour letter seen at position i.
 */
export type Face = 'U' | 'R' | 'F' | 'D' | 'L' | 'B'
export const FACES: readonly Face[] = ['U', 'R', 'F', 'D', 'L', 'B']

type V3 = readonly [number, number, number]
export interface Sticker {
  face: Face
  /** Cubie centre; coordinates run from -(n-1) to n-1 in steps of 2. x → right, y → up, z → front. */
  pos: V3
  normal: V3
}

const NORMAL: Record<Face, V3> = { U: [0, 1, 0], R: [1, 0, 0], F: [0, 0, 1], D: [0, -1, 0], L: [-1, 0, 0], B: [0, 0, -1] }

function stickerPos(face: Face, r: number, c: number, n: number): V3 {
  const m = n - 1
  const a = 2 * c - m
  const b = 2 * r - m
  switch (face) {
    case 'U': return [a, m, b]
    case 'D': return [a, -m, -b]
    case 'F': return [a, -b, m]
    case 'B': return [-a, -b, -m]
    case 'R': return [m, -b, -a]
    case 'L': return [-m, -b, a]
  }
}

interface Geometry { stickers: Sticker[]; index: Map<string, number> }
const geometryCache = new Map<number, Geometry>()
const keyOf = (p: V3, n: V3) => `${p.join()}|${n.join()}`

export function geometry(n: number): Geometry {
  let g = geometryCache.get(n)
  if (!g) {
    const stickers: Sticker[] = []
    for (const face of FACES)
      for (let r = 0; r < n; r++)
        for (let c = 0; c < n; c++) stickers.push({ face, pos: stickerPos(face, r, c, n), normal: NORMAL[face] })
    g = { stickers, index: new Map(stickers.map((s, i) => [keyOf(s.pos, s.normal), i])) }
    geometryCache.set(n, g)
  }
  return g
}

/** One parsed move: quarter turns clockwise (1..3) of layers [from, to] counted from `face`, 0 = outer. */
export interface Move { face: Face; from: number; to: number; turns: number; rotation: boolean }

export class AlgError extends Error {
  constructor(readonly token: string) {
    super(`Unknown move: ${token}`)
  }
}

const SLICE: Record<string, Face> = { M: 'L', E: 'D', S: 'F' }
const ROT: Record<string, Face> = { x: 'R', y: 'U', z: 'F' }

export function parseMove(token: string, n: number): Move {
  const m = /^(\d*)([URFDLBurfdlbMESxyz])(w?)(2?)('?)$/.exec(token)
  if (!m) throw new AlgError(token)
  const [, num, letter, w, two, prime] = m as unknown as [string, string, string, string, string, string]
  let turns = two ? 2 : 1
  if (prime) turns = 4 - turns
  if (letter in ROT) {
    if (num || w) throw new AlgError(token)
    return { face: ROT[letter]!, from: 0, to: n - 1, turns, rotation: true }
  }
  if (letter in SLICE) {
    if (num || w || n % 2 === 0) throw new AlgError(token)
    const mid = (n - 1) / 2
    return { face: SLICE[letter]!, from: mid, to: mid, turns, rotation: false }
  }
  const upper = letter.toUpperCase() as Face
  const wide = w === 'w' || letter !== upper
  if (w && letter !== upper) throw new AlgError(token)
  const depth = num ? Number(num) : wide ? 2 : 1
  if (depth < 1 || depth > n || (wide && depth >= n && n > 2)) throw new AlgError(token)
  return { face: upper, from: wide ? 0 : depth - 1, to: depth - 1, turns, rotation: false }
}

export function tokenize(alg: string): string[] {
  return alg.replace(/[()[\],]/g, ' ').replace(/[’‘`´]/g, "'").trim().split(/\s+/).filter(Boolean)
}

export const parseAlg = (alg: string, n = 3): Move[] => tokenize(alg).map((t) => parseMove(t, n))

/** Rotates a vector 90° clockwise as seen when looking at `face` from outside. */
function rotateCW(face: Face, [x, y, z]: V3): V3 {
  switch (face) {
    case 'R': return [x, z, -y]
    case 'L': return [x, -z, y]
    case 'U': return [-z, y, x]
    case 'D': return [z, y, -x]
    case 'F': return [y, -x, z]
    case 'B': return [-y, x, z]
  }
}

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const permCache = new Map<string, Int16Array>()

/** perm[i] = where the sticker at position i goes. */
export function movePerm(move: Move, n: number): Int16Array {
  const key = `${n}${move.face}${move.from}-${move.to}*${move.turns}`
  let perm = permCache.get(key)
  if (!perm) {
    const { stickers, index } = geometry(n)
    perm = new Int16Array(stickers.length)
    stickers.forEach((s, i) => {
      const layer = (n - 1 - dot(s.pos, NORMAL[move.face])) / 2
      let { pos, normal } = s as { pos: V3; normal: V3 }
      if (layer >= move.from && layer <= move.to)
        for (let k = 0; k < move.turns; k++) {
          pos = rotateCW(move.face, pos)
          normal = rotateCW(move.face, normal)
        }
      perm![i] = index.get(keyOf(pos, normal))!
    })
    permCache.set(key, perm)
  }
  return perm
}

export type State = string

export const solved = (n = 3): State => FACES.map((f) => f.repeat(n * n)).join('')

export function applyMoves(state: State, moves: readonly Move[], n = 3): State {
  let cur = state.split('')
  for (const m of moves) {
    const p = movePerm(m, n)
    const next = new Array<string>(cur.length)
    for (let i = 0; i < cur.length; i++) next[p[i]!] = cur[i]!
    cur = next
  }
  return cur.join('')
}

export const apply = (state: State, alg: string, n = 3): State => applyMoves(state, parseAlg(alg, n), n)

function flipToken(t: string): string {
  if (t.endsWith("2'")) return t.slice(0, -1)
  if (t.endsWith('2')) return t
  return t.endsWith("'") ? t.slice(0, -1) : t + "'"
}

export const invert = (alg: string): string => tokenize(alg).reverse().map(flipToken).join(' ')

/** Mirror across the left–right plane: R↔L, directions change, M and x stay. */
export function mirror(alg: string): string {
  return tokenize(alg)
    .map((t) => {
      const swapped = t.replace(/[RLrl]/, (c) => ({ R: 'L', L: 'R', r: 'l', l: 'r' })[c]!)
      return /[Mx]/.test(t) ? t : flipToken(swapped)
    })
    .join(' ')
}

const ROTATIONS: string[] = (() => {
  const out: string[] = []
  for (const a of ['', 'x', 'x2', "x'", 'z', "z'"]) for (const b of ['', 'y', 'y2', "y'"]) out.push(`${a} ${b}`.trim())
  return out
})()

/** Turns the whole cube so that the U and F centres are back in place (odd cubes only). */
export function normalizeRotation(state: State, n = 3): State {
  const mid = (n * n - 1) / 2
  for (const r of ROTATIONS) {
    const s = apply(state, r, n)
    if (s[mid] === 'U' && s[2 * n * n + mid] === 'F') return s
  }
  return state
}

export const allRotations = (state: State, n: number): State[] => ROTATIONS.map((r) => apply(state, r, n))

/** Solved in any orientation of the whole cube. */
export function isSolved(state: State, n = 3): boolean {
  const k = n * n
  for (let f = 0; f < 6; f++) for (let i = 1; i < k; i++) if (state[f * k + i] !== state[f * k]) return false
  return true
}

export const AUF = ['', 'U', 'U2', "U'"] as const
