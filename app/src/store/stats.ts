import type { Solve } from './types'

/** All maths is in centiseconds. DNF is Infinity: worse than any time. */
export const DNF = Infinity

export const toCs = (s: Pick<Solve, 'ms' | 'penalty'>): number => (s.penalty === 'DNF' ? DNF : Math.floor(s.ms / 10) + s.penalty * 100)

export const trimOf = (n: number): number => (n <= 12 ? 1 : Math.ceil(n * 0.05))

/** Trimmed average of exactly these results, rounded to 0.01 s. */
export function average(cs: readonly number[]): number {
  const n = cs.length
  const cut = trimOf(n)
  const sorted = [...cs].sort((a, b) => a - b)
  let sum = 0
  for (let i = cut; i < n - cut; i++) sum += sorted[i]!
  return sum === Infinity ? DNF : Math.round(sum / (n - 2 * cut))
}

/** Average of the last n results; null when there are not enough. */
export const currentAverage = (cs: readonly number[], n: number): number | null => (cs.length < n ? null : average(cs.slice(-n)))

/** Average of n ending at every solve; null for the first n-1. Fast enough for tens of thousands. */
export function rollingAverage(cs: readonly number[], n: number): (number | null)[] {
  const cut = trimOf(n)
  const win: number[] = []
  const place = (v: number) => {
    let lo = 0, hi = win.length
    while (lo < hi) { const m = (lo + hi) >> 1; if (win[m]! < v) lo = m + 1; else hi = m }
    return lo
  }
  return cs.map((v, i) => {
    if (i >= n) win.splice(place(cs[i - n]!), 1)
    win.splice(place(v), 0, v)
    if (win.length < n) return null
    let sum = 0
    for (let k = cut; k < n - cut; k++) sum += win[k]!
    return sum === Infinity ? DNF : Math.round(sum / (n - 2 * cut))
  })
}

export function best(xs: readonly (number | null)[]): number | null {
  let b: number | null = null
  for (const x of xs) if (x !== null && x !== DNF && (b === null || x < b)) b = x
  return b
}

/** Mean of all results without DNF. */
export function mean(cs: readonly number[]): number | null {
  let sum = 0, n = 0
  for (const c of cs) if (c !== DNF) { sum += c; n++ }
  return n ? Math.round(sum / n) : null
}
export function deviation(cs: readonly number[]): number | null {
  const ok = cs.filter((c) => c !== DNF)
  if (ok.length < 2) return null
  const m = ok.reduce((a, b) => a + b, 0) / ok.length
  return Math.round(Math.sqrt(ok.reduce((a, b) => a + (b - m) ** 2, 0) / (ok.length - 1)))
}

export const AVERAGES = [5, 12, 50, 100] as const
export interface Summary {
  count: number
  dnf: number
  best: number | null
  mean: number | null
  sd: number | null
  avg: Record<number, { now: number | null; best: number | null }>
}
export function summarize(cs: readonly number[]): Summary {
  return {
    count: cs.length, dnf: cs.filter((c) => c === DNF).length, best: best(cs), mean: mean(cs), sd: deviation(cs),
    avg: Object.fromEntries(AVERAGES.map((n) => {
      const all = rollingAverage(cs, n)
      return [n, { now: all.length ? all[all.length - 1]! : null, best: best(all) }]
    })),
  }
}

/** Indexes of the solves that were a record when they were done. */
export function recordIndexes(cs: readonly number[]): number[] {
  const out: number[] = []
  let b = DNF
  cs.forEach((c, i) => { if (c < b) { b = c; out.push(i) } })
  return out
}

/** Did the last solve set a new record? The very first result is not celebrated. */
export function freshRecords(cs: readonly number[]): ('single' | 5 | 12 | 50 | 100)[] {
  const n = cs.length
  const last = cs[n - 1]
  if (last === undefined || n < 2) return []
  const out: ('single' | 5 | 12 | 50 | 100)[] = []
  const before = best(cs.slice(0, -1))
  if (last !== DNF && before !== null && last < before) out.push('single')
  for (const k of AVERAGES) {
    if (n <= k) continue
    const all = rollingAverage(cs, k)
    const prev = best(all.slice(0, -1))
    const now = all[n - 1]!
    if (now !== null && now !== DNF && prev !== null && now < prev) out.push(k)
  }
  return out
}

export function formatCs(cs: number | null | undefined): string {
  if (cs === null || cs === undefined) return '—'
  if (cs === DNF) return 'DNF'
  const s = Math.floor(cs / 100)
  const c = String(cs % 100).padStart(2, '0')
  if (s < 60) return `${s}.${c}`
  const m = Math.floor(s / 60)
  const ss = String(s % 60).padStart(2, '0')
  if (m < 60) return `${m}:${ss}.${c}`
  return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${ss}.${c}`
}
export const formatMs = (ms: number): string => formatCs(Math.floor(ms / 10))
/** "14.21+" marks an added two-second penalty. */
export const formatSolve = (s: Pick<Solve, 'ms' | 'penalty'>): string => formatCs(toCs(s)) + (s.penalty === 2 ? '+' : '')

/* ---- Stages ---- */
export const STAGES = ['cross', 'f2l', 'oll', 'pll'] as const
export type Stage = (typeof STAGES)[number]
/** Reference points in seconds. They are a guide, not a norm. */
export const STAGE_GUIDE: Record<20 | 30, readonly number[]> = { 30: [4, 15, 5, 6], 20: [2.5, 10, 3.5, 4] }

/** Splits are cumulative; a skipped stage repeats the previous split. */
export const stageTimes = (splits: readonly number[]): number[] => splits.map((s, i) => s - (i ? splits[i - 1]! : 0))

export function worstStage(times: readonly number[], guide: 20 | 30): { stage: Stage; lossMs: number } | null {
  let worst: { stage: Stage; lossMs: number } | null = null
  times.forEach((t, i) => {
    const lossMs = t - STAGE_GUIDE[guide][i]! * 1000
    if (lossMs > (worst?.lossMs ?? 0)) worst = { stage: STAGES[i]!, lossMs }
  })
  return worst
}
