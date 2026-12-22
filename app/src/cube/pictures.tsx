import { memo } from 'react'
import type { AlgCase, TwoLookStep } from '../data/algs'
import { BODY, FAINT, GRAY, WHITE_TOP, YELLOW_TOP, type Scheme } from './colors'
import { geometry, movePerm, parseMove, type Sticker } from './model'

const f = (n: number) => +n.toFixed(2)

/* ---------- Top view: OLL and PLL ---------- */

/** Side stickers around the top face: [facelet index, side, position along the side as seen in the picture]. */
function sideStickers(n: number) {
  const g = geometry(n)
  const m = n - 1
  const out: { i: number; side: 'B' | 'R' | 'F' | 'L'; k: number }[] = []
  g.stickers.forEach((s, i) => {
    if (s.pos[1] !== m || s.face === 'U') return
    const along = s.face === 'F' || s.face === 'B' ? s.pos[0] : s.pos[2]
    out.push({ i, side: s.face as 'B', k: (along + m) / 2 })
  })
  return out
}

interface TopProps {
  state: string
  n?: number
  colour: (index: number) => string
  arrows?: [number, number][]
  title?: string
}

export function TopView({ state: _s, n = 3, colour, arrows, title }: TopProps) {
  const size = 72 / n
  const o = 14
  const gap = n > 3 ? 1.2 : 1.6
  const cell = (k: number) => o + k * size
  const centre = (i: number) => [cell(i % n) + size / 2, cell(Math.floor(i / n)) + size / 2] as const
  return (
    <svg viewBox="0 0 100 100" className="pic" role="img" aria-label={title} aria-hidden={title ? undefined : true}>
      <rect x="11.5" y="11.5" width="77" height="77" rx="6" fill={BODY} />
      {Array.from({ length: n * n }, (_, i) => (
        <rect key={i} x={f(cell(i % n) + gap / 2)} y={f(cell(Math.floor(i / n)) + gap / 2)} width={f(size - gap)} height={f(size - gap)} rx="2.6" fill={colour(i)} />
      ))}
      {sideStickers(n).map(({ i, side, k }) => {
        if (colour(i) === FAINT) return null
        const a = cell(k) + gap / 2
        const w = size - gap
        const p = side === 'B' ? [a, 2, w, 7.5] : side === 'F' ? [a, 90.5, w, 7.5] : side === 'L' ? [2, a, 7.5, w] : [90.5, a, 7.5, w]
        return <rect key={i} x={f(p[0]!)} y={f(p[1]!)} width={f(p[2]!)} height={f(p[3]!)} rx="2" fill={colour(i)} />
      })}
      {arrows && <Arrows arrows={arrows} centre={centre} />}
    </svg>
  )
}

function Arrows({ arrows, centre }: { arrows: [number, number][]; centre: (i: number) => readonly [number, number] }) {
  const has = (a: number, b: number) => arrows.some(([x, y]) => x === a && y === b)
  const ink = '#1A1A1C'
  return (
    <g stroke={ink} strokeWidth="2.6" fill={ink} strokeLinecap="round">
      {arrows.map(([a, b]) => {
        const both = has(b, a)
        if (both && a > b) return null
        const [x1, y1] = centre(a)
        const [x2, y2] = centre(b)
        const len = Math.hypot(x2 - x1, y2 - y1)
        const ux = (x2 - x1) / len
        const uy = (y2 - y1) / len
        const head = (x: number, y: number, dx: number, dy: number) => (
          <polygon stroke="none" points={[[x, y], [x - dx * 8 - dy * 4.4, y - dy * 8 + dx * 4.4], [x - dx * 8 + dy * 4.4, y - dy * 8 - dx * 4.4]].map((p) => p.map(f).join()).join(' ')} />
        )
        const s = both ? 8 : 2
        return (
          <g key={`${a}-${b}`}>
            <line x1={f(x1 + ux * s)} y1={f(y1 + uy * s)} x2={f(x2 - ux * 8)} y2={f(y2 - uy * 8)} />
            {head(x2 - ux, y2 - uy, ux, uy)}
            {both && head(x1 + ux, y1 + uy, -ux, -uy)}
          </g>
        )
      })}
    </g>
  )
}

/* ---------- Isometric view: F2L, 2×2, 4×4, moves ---------- */

const C = Math.cos(Math.PI / 6)
type P2 = readonly [number, number]

/** Projects cube coordinates (±n) so that U is on top, F bottom left, R bottom right. */
function project(n: number, flip: boolean) {
  const k = 46 / (2 * n)
  return ([x, y, z]: readonly [number, number, number]): P2 => [f(50 + (flip ? -1 : 1) * (x - z) * C * k), f(50 + ((x + z) * 0.5 - y) * k)]
}

function quad(s: Sticker, shrink: number): [number, number, number][] {
  const c = s.pos.map((v, i) => v + s.normal[i]!) as [number, number, number]
  const axes = [0, 1, 2].filter((i) => s.normal[i] === 0) as [number, number]
  return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => {
    const p = [...c] as [number, number, number]
    p[axes[0]] = c[axes[0]]! + a! * shrink
    p[axes[1]] = c[axes[1]]! + b! * shrink
    return p
  })
}

interface IsoProps { n?: number; colour: (index: number, s: Sticker) => string; flip?: boolean; title?: string; children?: (p: (v: readonly [number, number, number]) => P2) => React.ReactNode }

export function IsoView({ n = 3, colour, flip = false, title, children }: IsoProps) {
  const p = project(n, flip)
  const e = n + 0.06 * n
  const hull = [[-e, e, -e], [e, e, -e], [e, -e, -e], [e, -e, e], [-e, -e, e], [-e, e, e]] as [number, number, number][]
  return (
    <svg viewBox="0 0 100 100" className="pic" role="img" aria-label={title} aria-hidden={title ? undefined : true}>
      <polygon points={hull.map((v) => p(v).join()).join(' ')} fill={BODY} stroke={BODY} strokeWidth="2.5" strokeLinejoin="round" />
      {geometry(n).stickers.map((s, i) => {
        if (s.face !== 'U' && s.face !== 'F' && s.face !== 'R') return null
        const fill = colour(i, s)
        return <polygon key={i} points={quad(s, n > 3 ? 0.86 : 0.88).map((v) => p(v).join()).join(' ')} fill={fill} stroke={fill} strokeWidth="0.9" strokeLinejoin="round" />
      })}
      {children?.(p)}
    </svg>
  )
}

/* ---------- Pictures of cases ---------- */

const g3 = geometry(3)
const samePiece = (p: readonly number[], q: readonly number[]) => p.every((v, i) => v === q[i]! * 2)

function f2lColour(c: AlgCase, flip: boolean) {
  const scheme = flip ? { ...YELLOW_TOP, R: YELLOW_TOP.L!, L: YELLOW_TOP.R! } : YELLOW_TOP
  return (i: number, s: Sticker) => {
    const letter = c.facelets[i]!
    if (c.corner && samePiece(s.pos, c.corner.pos)) return scheme[letter]!
    if (c.edge && samePiece(s.pos, c.edge.pos)) return scheme[letter]!
    // Everything below the top layer is already solved, except the open slot in front.
    const inSlot = s.pos[0] === 2 && s.pos[2] === 2
    if (s.pos[1] < 2 && !inSlot) return scheme[letter]!
    return GRAY
  }
}

/** Which stickers matter at a two-look step; the rest are toned down. */
function matters(step: TwoLookStep, i: number): boolean {
  const [x, , z] = g3.stickers[i]!.pos
  const corner = x !== 0 && z !== 0
  const centre = x === 0 && z === 0
  return centre || (step.endsWith('corners') ? corner : !corner)
}

export const CasePic = memo(function CasePic({ c, focus = false, left = false, title }: { c: AlgCase; focus?: boolean; left?: boolean; title?: string }) {
  if (c.set === 'F2L') return <IsoView colour={f2lColour(c, left)} flip={left} title={title} />
  const step = focus ? c.twoLook?.step : undefined
  const base = c.set === 'OLL' ? (i: number) => (c.facelets[i] === 'U' ? YELLOW_TOP.U! : GRAY) : (i: number) => YELLOW_TOP[c.facelets[i]!]!
  const top = c.set === 'PLL'
  const colour = (i: number) => (step && !matters(step, i) && !(top && i < 9) ? FAINT : base(i))
  const arrows = c.set !== 'PLL' ? undefined : step ? c.arrows?.filter(([a]) => matters(step, a)) : c.arrows
  return <TopView state={c.facelets} colour={colour} arrows={arrows} title={title} />
})

/** Any N×N state seen from the corner, yellow on top. */
export const StatePic = memo(function StatePic({ state, n, title }: { state: string; n: number; title?: string }) {
  return <IsoView n={n} colour={(i) => YELLOW_TOP[state[i]!]!} title={title} />
})
export const StateTopPic = memo(function StateTopPic({ state, n, title }: { state: string; n: number; title?: string }) {
  return <TopView state={state} n={n} colour={(i) => YELLOW_TOP[state[i]!]!} title={title} />
})

/* ---------- Unfolded cube for scrambles ---------- */

export const CubeNet = memo(function CubeNet({ state, n = 3, scheme = WHITE_TOP, title }: { state: string; n?: number; scheme?: Scheme; title?: string }) {
  const faceAt: [number, number, number][] = [[0, 1, 0], [1, 2, 1], [2, 1, 1], [3, 1, 2], [4, 0, 1], [5, 3, 1]]
  const u = 30 / n
  const g = 2
  return (
    <svg viewBox={`0 0 ${4 * 30 + 3 * g} ${3 * 30 + 2 * g}`} className="net" role="img" aria-label={title} aria-hidden={title ? undefined : true}>
      {faceAt.map(([face, fx, fy]) => {
        const x0 = fx * (30 + g)
        const y0 = fy * (30 + g)
        return (
          <g key={face}>
            <rect x={x0} y={y0} width="30" height="30" rx="2.4" fill={BODY} />
            {Array.from({ length: n * n }, (_, i) => (
              <rect key={i} x={f(x0 + (i % n) * u + 0.7)} y={f(y0 + Math.floor(i / n) * u + 0.7)} width={f(u - 1.4)} height={f(u - 1.4)} rx="1.2" fill={scheme[state[face * n * n + i]!]!} />
            ))}
          </g>
        )
      })}
    </svg>
  )
})

/* ---------- One move: highlighted layer and an arrow bent over the edge ---------- */

export const MovePic = memo(function MovePic({ move, n = 3, title }: { move: string; n?: number; title?: string }) {
  const m = parseMove(move, n)
  const single = movePerm({ ...m, turns: 1 }, n)
  const g = geometry(n)
  const axis = g.stickers.find((s) => s.face === m.face)!.normal
  const ax = axis.findIndex((v) => v !== 0)
  const sign = axis[ax]!
  const layer = (s: Sticker) => (n - 1 - s.pos[ax]! * sign) / 2
  const moved = (s: Sticker) => layer(s) >= m.from && layer(s) <= m.to
  const mid = sign * (n - 1 - (m.from + m.to))
  // The two visible faces the layer passes over, in the direction of the turn.
  const visible = (['U', 'F', 'R'] as const).filter((x) => g.stickers.find((s) => s.face === x)!.normal[ax] === 0)
  const next = (from: string) => {
    const i = g.stickers.findIndex((s) => s.face === from && moved(s))
    return g.stickers[single[i]!]!.face
  }
  const ccw = m.turns === 3
  let [a, b] = visible as [string, string]
  if (next(a) !== b) [a, b] = [b, a]
  if (ccw) [a, b] = [b, a]
  const nA = g.stickers.find((s) => s.face === a)!.normal
  const nB = g.stickers.find((s) => s.face === b)!.normal
  const at = (ka: number, kb: number) => {
    const v = [0, 0, 0].map((_, i) => nA[i]! * ka + nB[i]! * kb) as [number, number, number]
    v[ax] = mid
    return v
  }
  const far = -0.62 * n
  return (
    <IsoView n={n} colour={(_, s) => (moved(s) ? 'var(--move-on)' : 'var(--move-off)')} title={title}>
      {(p) => {
        const s = p(at(n, far))
        const k = p(at(n, n))
        const e = p(at(far, n))
        const len = Math.hypot(e[0] - k[0], e[1] - k[1])
        const d: P2 = [(e[0] - k[0]) / len, (e[1] - k[1]) / len]
        const head = (back: number) => {
          const x = e[0] - d[0] * back
          const y = e[1] - d[1] * back
          return `M${f(x - d[0] * 8 - d[1] * 6)} ${f(y - d[1] * 8 + d[0] * 6)}L${f(x)} ${f(y)}L${f(x - d[0] * 8 + d[1] * 6)} ${f(y - d[1] * 8 - d[0] * 6)}`
        }
        const path = `M${s.join(' ')}L${k.join(' ')}L${e.join(' ')}${head(0)}${m.turns === 2 ? head(7) : ''}`
        return (
          <g fill="none" strokeLinecap="round" strokeLinejoin="round">
            <path d={path} stroke="var(--move-on)" strokeWidth="7.5" />
            <path d={path} stroke="var(--move-arrow)" strokeWidth="3.4" />
          </g>
        )
      }}
    </IsoView>
  )
})
