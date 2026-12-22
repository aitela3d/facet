import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { DNF, formatCs } from '../store/stats'
import './charts.css'

function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(0)
  useEffect(() => {
    const el = ref.current!
    const ro = new ResizeObserver(() => setW(Math.round(el.clientWidth)))
    ro.observe(el)
    setW(Math.round(el.clientWidth))
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

/** Round steps for a time axis, in centiseconds. */
export function ticks(lo: number, hi: number, want = 4): number[] {
  const steps = [10, 20, 50, 100, 200, 500, 1000, 1500, 3000, 6000, 12000, 30000, 60000]
  const st = steps.find((s) => (hi - lo) / s <= want) ?? Math.ceil((hi - lo) / want / 60000) * 60000
  const out: number[] = []
  for (let v = Math.ceil(lo / st) * st; v <= hi; v += st) out.push(v)
  return out
}
const axis = (cs: number) => (cs % 100 ? (cs / 100).toFixed(1) : cs >= 6000 ? formatCs(cs).slice(0, -3) : String(cs / 100))

function quantile(xs: readonly number[], q: number) {
  const s = [...xs].sort((a, b) => a - b)
  return s[Math.min(s.length - 1, Math.floor(q * s.length))]!
}

export interface TimePoint { cs: number; tip: ReactNode }
interface TimeProps { points: readonly number[]; avg?: readonly (number | null)[]; records?: readonly number[]; goal?: number; tip: (i: number) => ReactNode; label: string; height?: number }

/** Results in order: quiet dots, a 2 px line for the average, a dashed goal. Many results are thinned to what fits the width. */
export function TimeChart({ points, avg, records = [], goal, tip, label, height = 240 }: TimeProps) {
  const [ref, w] = useWidth()
  const [hover, setHover] = useState<number | null>(null)
  const n = points.length
  const L = 40, R = 12, T = 12, B = 14
  const view = useMemo(() => {
    if (!w || !n) return null
    const ok = points.filter((p) => p !== DNF)
    if (!ok.length) return null
    // One very slow solve must not flatten all the others: it is drawn at the top edge.
    let hi = Math.max(quantile(ok, 0.98) * 1.06, goal ? goal * 1.04 : 0)
    let lo = Math.min(ok.reduce((a, b) => Math.min(a, b), Infinity) * 0.94, goal ? goal * 0.96 : Infinity)
    if (hi - lo < 100) { hi += 50; lo = Math.max(0, lo - 50) }
    const pw = w - L - R
    const x = (i: number) => L + (n === 1 ? pw / 2 : (i / (n - 1)) * pw)
    const y = (cs: number) => T + (1 - (Math.min(cs, hi) - lo) / (hi - lo)) * (height - T - B)
    const seen = new Set<number>()
    let dots = ''
    points.forEach((p, i) => {
      if (p === DNF) return
      const px = Math.round(x(i) * 2) / 2
      const py = Math.round(y(p) * 2) / 2
      const key = px * 10000 + py
      if (seen.has(key)) return
      seen.add(key)
      dots += `M${px} ${py}h0`
    })
    let line = ''
    if (avg) {
      // At most one step of the line per half pixel.
      const stride = Math.max(1, Math.floor(n / (pw * 2)))
      let pen = false
      for (let i = 0; i < n; i++) {
        if (i % stride && i !== n - 1) continue
        const a = avg[i]
        if (a === null || a === undefined || a === DNF) { pen = false; continue }
        line += `${pen ? 'L' : 'M'}${x(i).toFixed(1)} ${y(a).toFixed(1)}`
        pen = true
      }
    }
    return { x, y, dots, line, grid: ticks(lo, hi), r: n > 400 ? 2.2 : n > 100 ? 3.4 : 5 }
  }, [w, n, points, avg, goal, height])

  const move = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    setHover(Math.max(0, Math.min(n - 1, Math.round(((e.clientX - r.left - L) / (w - L - R)) * (n - 1) || 0))))
  }
  const hp = hover !== null && hover < n && view ? { i: hover, x: view.x(hover), y: points[hover] === DNF ? T : view.y(points[hover]!) } : null
  return (
    <div className="chart" ref={ref} style={{ height }}>
      {view && (
        <svg width={w} height={height} role="img" aria-label={label} onPointerMove={move} onPointerDown={move} onPointerLeave={() => setHover(null)}>
          {view.grid.map((g) => <g key={g}><line className="grid" x1={L} x2={w - R} y1={view.y(g)} y2={view.y(g)} /><text x={L - 8} y={view.y(g) + 4} textAnchor="end">{axis(g)}</text></g>)}
          {goal && <line className="goal" x1={L} x2={w - R} y1={view.y(goal)} y2={view.y(goal)} />}
          <path className={`dots ${avg ? '' : 'strong'}`} d={view.dots} style={{ strokeWidth: view.r }} />
          {!avg && n > 1 && n <= 400 && <path className="thin" d={points.map((p, i) => (p === DNF ? '' : `${i && points[i - 1] !== DNF ? 'L' : 'M'}${view.x(i).toFixed(1)} ${view.y(p).toFixed(1)}`)).join('')} />}
          <path className="line" d={view.line} />
          {records.map((i) => <path key={i} className="mark" d={`M${view.x(i)} ${view.y(points[i]!) - 5}l5 5-5 5-5-5z`} />)}
          {hp && <><line className="cross" x1={hp.x} x2={hp.x} y1={T} y2={height - B} /><circle className="hover-dot" cx={hp.x} cy={hp.y} r="4.5" /></>}
        </svg>
      )}
      {hp && <Tip x={hp.x} w={w}>{tip(hp.i)}</Tip>}
    </div>
  )
}

const Tip = ({ x, w, children }: { x: number; w: number; children: ReactNode }) => (
  <div className="tip" style={x > w / 2 ? { right: w - x + 10 } : { left: x + 10 }}>{children}</div>
)

export interface Bar { key: string; value: number; label: string; tip: ReactNode; hot?: boolean }
/** Columns from the zero line; labels under some of them, exact numbers on hover. */
export function Bars({ bars, label, height = 180 }: { bars: readonly Bar[]; label: string; height?: number }) {
  const [ref, w] = useWidth()
  const [hover, setHover] = useState<number | null>(null)
  const L = 30, T = 8, B = 22
  const max = Math.max(1, ...bars.map((b) => b.value))
  const step = [1, 2, 5, 10, 20, 50, 100, 200, 500, 1000, 2000, 5000].find((s) => max / s <= 4) ?? Math.ceil(max / 4)
  const top = Math.ceil(max / step) * step
  const slot = w ? (w - L) / Math.max(bars.length, 1) : 0
  const bw = Math.max(1, Math.min(slot - 2, 34))
  const y = (v: number) => T + (1 - v / top) * (height - T - B)
  const longest = Math.max(1, ...bars.map((b) => b.label.length))
  const every = Math.max(1, Math.ceil((longest * 7 + 10) / Math.max(slot, 1)))
  return (
    <div className="chart" ref={ref} style={{ height }}>
      {w > 0 && (
        <svg width={w} height={height} role="img" aria-label={label} onPointerLeave={() => setHover(null)}
          onPointerMove={(e) => { const i = Math.floor((e.clientX - e.currentTarget.getBoundingClientRect().left - L) / slot); setHover(i >= 0 && i < bars.length ? i : null) }}>
          {Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step).map((g) => <g key={g}><line className="grid" x1={L} x2={w} y1={y(g)} y2={y(g)} /><text x={L - 8} y={y(g) + 4} textAnchor="end">{g}</text></g>)}
          {bars.map((b, i) => {
            const x = L + i * slot + (slot - bw) / 2
            const h = y(0) - y(b.value)
            const r = Math.min(4, bw / 2, h)
            return (
              <g key={b.key}>
                {b.value > 0 && <path className={`bar ${hover === i ? 'over' : ''}`} d={`M${x} ${y(0)}v${-(h - r)}q0 ${-r} ${r} ${-r}h${bw - 2 * r}q${r} 0 ${r} ${r}v${h - r}z`} />}
                {i % every === 0 && <text x={x + bw / 2} y={height - 5} textAnchor="middle">{b.label}</text>}
              </g>
            )
          })}
        </svg>
      )}
      {hover !== null && bars[hover] && <Tip x={L + (hover + 0.5) * slot} w={w}>{bars[hover]!.tip}</Tip>}
    </div>
  )
}
