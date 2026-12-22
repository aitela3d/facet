/**
 * Sounds as models of real things being touched. No oscillators and no melodies: a short soft contact makes a body ring
 * in many of its own frequencies at once, the high ones die first, and a little room answers.
 * Pure maths: numbers in, samples out. The same code runs in the app and in tests.
 */
export const EVENTS = ['stop', 'ready', 'press', 'toggle', 'record', 'right', 'wrong', 'inspect8', 'inspect12'] as const
export type SoundEvent = (typeof EVENTS)[number]
export type Material = 'wood' | 'key' | 'felt'

interface Body {
  /** Lowest own frequency, Hz, and the others as multiples of it. Real things are never exact multiples. */
  f0: number; ratios: readonly number[]; amps: readonly number[]
  /** Ringing of the lowest frequency, ms to -60 dB, and the frequency above which ringing gets much shorter. */
  ring: number; soft: number
  /** How long the two things touch, ms: a finger is long and dull, a pebble is short and bright. */
  contact: number
  /** Rustle of the surface at the moment of touch: level, length ms, highest frequency. */
  grain: number; grainMs: number; grainTop: number
  /** The dull weight under the sound: level, Hz, ms. */
  weight: number; weightHz: number; weightMs: number
}
const BODY: Record<Material, Body> = {
  // A knuckle on a small wooden box.
  wood: { f0: 590, ratios: [1, 1.38, 1.83, 2.46, 3.22, 4.3], amps: [0.9, 1, 0.75, 0.5, 0.3, 0.15], ring: 58, soft: 1700, contact: 0.8, grain: 0.07, grainMs: 2.4, grainTop: 3200, weight: 0.12, weightHz: 300, weightMs: 38 },
  // The key of a good keyboard: mostly the click, hardly any ring.
  key: { f0: 1240, ratios: [1, 1.21, 1.46, 1.72, 2.13, 2.7, 3.4], amps: [0.7, 0.8, 1, 0.9, 0.7, 0.5, 0.3], ring: 17, soft: 4200, contact: 0.3, grain: 0.22, grainMs: 1.5, grainTop: 7000, weight: 0.16, weightHz: 480, weightMs: 24 },
  // A finger on thick felt.
  felt: { f0: 455, ratios: [1, 1.34, 1.72, 2.2, 2.9, 3.8], amps: [0.8, 1, 0.8, 0.5, 0.26, 0.1], ring: 66, soft: 1200, contact: 1.2, grain: 0.09, grainMs: 5, grainTop: 1500, weight: 0.1, weightHz: 230, weightMs: 46 },
}

/** One touch. `pitch` moves the size of the thing, `ring` how freely it sounds, `hard` how firmly it is touched. */
interface Hit { at: number; pitch?: number; ring?: number; hard?: number; level?: number; weight?: number; pan?: number }
/** A warm soft-mallet note, far behind the touch. Hz. */
interface Note { at: number; hz: number; level: number; ring: number }
/** `loud` and `glow`: loudness of the touches and of the notes behind them, dB. */
interface Score { hits: Hit[]; notes?: Note[]; loud: number; glow?: number }

const A4 = 440, E5 = 659.26, Fs5 = 739.99, B5 = 987.77, Cs6 = 1108.73

/** What happens on each event. Loudness is in dB of what the ear gets, not of peaks. */
export function score(m: Material, e: SoundEvent): Score {
  const two = m === 'key' ? 62 : 74
  switch (e) {
    case 'press': return { loud: -37, hits: [{ at: 0, pitch: 1.04, ring: 0.7, hard: 0.85 }] }
    // A switch has two moments: it gives way, then lands.
    case 'toggle': return { loud: -37, hits: [{ at: 0, pitch: 1.22, ring: 0.5, level: 0.45, weight: 0.3, pan: -0.15 }, { at: 34, pitch: 0.98, ring: 0.7, pan: 0.15 }] }
    case 'ready': return { loud: -34, hits: [{ at: 0, pitch: 1.28, ring: 0.95, weight: 0.5 }] }
    case 'stop': return { loud: -30, hits: [{ at: 0, pitch: 0.84, ring: 1.25, hard: 1.1, weight: 1.35 }] }
    case 'record': return {
      loud: -31, glow: -31, hits: [{ at: 0, pitch: 0.84, ring: 1.25, weight: 1.2 }],
      notes: [{ at: 60, hz: A4, level: 0.9, ring: 900 }, { at: 105, hz: E5, level: 0.8, ring: 900 }, { at: 155, hz: B5, level: 0.55, ring: 950 }, { at: 230, hz: Cs6, level: 0.32, ring: 1000 }],
    }
    case 'right': return { loud: -36, glow: -35, hits: [{ at: 0, pitch: 1.1, ring: 0.8, level: 0.7 }], notes: [{ at: 8, hz: E5, level: 0.6, ring: 380 }, { at: 80, hz: B5, level: 0.5, ring: 480 }] }
    case 'wrong': return { loud: -33, hits: [{ at: 0, pitch: 0.7, ring: 0.6, hard: 0.7, weight: 1.6 }, { at: 96, pitch: 0.64, ring: 0.6, hard: 0.6, level: 0.75, weight: 1.6 }] }
    case 'inspect8': return { loud: -32, glow: -32, hits: [{ at: 0, pitch: 1.12, ring: 1.2 }], notes: [{ at: 0, hz: Fs5, level: 0.55, ring: 480 }] }
    case 'inspect12': return { loud: -31, glow: -31, hits: [{ at: 0, pitch: 1.12, ring: 1.2 }, { at: two * 2, pitch: 1.16, ring: 1.2 }], notes: [{ at: 0, hz: Fs5, level: 0.5, ring: 380 }, { at: two * 2, hz: Fs5, level: 0.55, ring: 520 }] }
  }
}

function random(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 1
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296 }
}

/** Own frequencies set ringing by one push. `push` is what the touch does to the body, sample by sample. */
function ringOut(out: Float32Array, from: number, push: Float32Array, hz: number, amp: number, t60: number, rate: number) {
  if (hz > rate * 0.42 || t60 <= 0) return
  const w = (2 * Math.PI * hz) / rate
  const r = Math.exp(-6.9078 / ((t60 / 1000) * rate))
  const a = 2 * r * Math.cos(w)
  const b = -r * r
  // Only what sounds: the slow bend of the body under the finger is left out, it would be a thud.
  const g = amp / 2
  const end = Math.min(out.length, from + push.length + Math.ceil((t60 / 1000) * rate * 1.25))
  let y1 = 0, y2 = 0
  for (let i = from, k = 0; i < end; i++, k++) {
    const y = ((push[k] ?? 0) - (push[k - 2] ?? 0)) * g + a * y1 + b * y2
    y2 = y1; y1 = y
    out[i]! += y
  }
}

/** A smooth push of the given length; its area is 1, so a longer one is duller but not weaker. */
function pushOf(ms: number, rate: number): Float32Array {
  const n = Math.max(3, Math.round((ms / 1000) * rate))
  const p = new Float32Array(n)
  for (let i = 0; i < n; i++) p[i] = (1 - Math.cos((2 * Math.PI * (i + 0.5)) / n)) / n
  return p
}

function touch(out: Float32Array, b: Body, h: Hit, rnd: () => number, rate: number, side: number) {
  const from = Math.round((h.at / 1000) * rate)
  const level = h.level ?? 1
  const hard = (h.hard ?? 1)
  const contact = b.contact / hard
  const push = pushOf(contact, rate)
  // Nothing is touched twice in exactly the same way.
  const size = (h.pitch ?? 1) * (1 + (rnd() - 0.5) * 0.024)
  const near = 1 + (h.pan ?? 0) * side
  b.ratios.forEach((q, i) => {
    const hz = b.f0 * q * size * (1 + (rnd() - 0.5) * 0.01)
    const t60 = (b.ring * (h.ring ?? 1)) / (1 + (hz / (b.soft)) ** 2)
    ringOut(out, from, push, hz, b.amps[i]! * level * near * (0.85 + rnd() * 0.3), t60, rate)
  })
  ringOut(out, from, pushOf(Math.max(2.2, contact), rate), b.weightHz * (0.97 + rnd() * 0.06), b.weight * (h.weight ?? 1) * level * 1.6, b.weightMs, rate)
  // The rustle: noise that is over before the ear can call it noise.
  const n = Math.round((b.grainMs / 1000) * rate * 3)
  const top = 1 - Math.exp((-2 * Math.PI * Math.min(rate * 0.4, b.grainTop * hard)) / rate)
  const low = 1 - Math.exp((-2 * Math.PI * 320) / rate)
  let lp = 0, lp2 = 0, hp = 0
  for (let i = 0; i < n && from + i < out.length; i++) {
    const t = (i / rate) * 1000
    const env = Math.min(1, t / 0.35) * Math.exp((-3 * t) / b.grainMs)
    lp += top * (rnd() * 2 - 1 - lp); lp2 += top * (lp - lp2); hp += low * (lp2 - hp)
    out[from + i]! += (lp2 - hp) * env * b.grain * level * near * hard
  }
}

/** A soft mallet on a wooden bar: the overtones of a marimba, struck so gently that only a glow is left. */
function mallet(out: Float32Array, n: Note, rnd: () => number, rate: number) {
  const from = Math.round((n.at / 1000) * rate)
  const push = pushOf(1.5, rate)
  const parts: [number, number, number][] = [[1, 1, 1], [1.0025, 0.45, 1.15], [3.93, 0.11, 0.28], [9.4, 0.025, 0.1]]
  for (const [q, a, r] of parts) ringOut(out, from, push, n.hz * q * (1 + (rnd() - 0.5) * 0.002), a * n.level * 0.62, n.ring * r, rate)
}

/** A small quiet room: four echo paths feeding each other. Different on the left and on the right. */
function room(l: Float32Array, r: Float32Array, amount: number, rate: number) {
  const lens = [7.31, 9.73, 12.19, 15.37].map((ms) => Math.round((ms / 1000) * rate))
  const lines = lens.map((n) => new Float32Array(n))
  const damp = [0, 0, 0, 0]
  const keep = lens.map((n) => 10 ** ((-3 * n) / (0.17 * rate)))
  const cut = 1 - Math.exp((-2 * Math.PI * 3400) / rate)
  const low = 1 - Math.exp((-2 * Math.PI * 260) / rate)
  let hp = 0
  for (let i = 0; i < l.length; i++) {
    const o = lines.map((d, k) => (damp[k]! += cut * (d[i % lens[k]!]! - damp[k]!)) * keep[k]!)
    const dry = (l[i]! + r[i]!) * 0.5
    hp += low * (dry - hp)
    const x = dry - hp
    const [a, b, c, d] = o as [number, number, number, number]
    lines[0]![i % lens[0]!] = x + 0.5 * (a + b + c + d)
    lines[1]![i % lens[1]!] = x + 0.5 * (a - b + c - d)
    lines[2]![i % lens[2]!] = -x + 0.5 * (a + b - c - d)
    lines[3]![i % lens[3]!] = x + 0.5 * (a - b - c + d)
    l[i]! += (a - c + 0.6 * d) * amount
    r[i]! += (b - d + 0.6 * a) * amount
  }
}

/** Loudest 25 ms as the ear hears it: without the rumble that small speakers do not play. */
export function loudness(ch: readonly Float32Array[], rate: number): number {
  const w = Math.round(rate * 0.025)
  const k = 1 - Math.exp((-2 * Math.PI * 350) / rate)
  const lows = ch.map(() => 0)
  const win = new Float32Array(w)
  let sum = 0, top = 0
  for (let i = 0; i < ch[0]!.length; i++) {
    let e = 0
    ch.forEach((c, j) => { lows[j]! += k * (c[i]! - lows[j]!); e += (c[i]! - lows[j]! * 0.75) ** 2 / ch.length })
    sum += e - win[i % w]!
    win[i % w] = e
    if (sum > top) top = sum
  }
  return 10 * Math.log10(top / w + 1e-12)
}
export const PEAK = 10 ** (-9 / 20)
function level(ch: readonly Float32Array[], db: number, rate: number) {
  const g = 10 ** ((db - loudness(ch, rate)) / 20)
  for (const x of ch) for (let i = 0; i < x.length; i++) x[i]! *= g
}

/** Finished stereo sound. Another `seed` gives the same sound touched a little differently. */
export function make(m: Material, e: SoundEvent, rate = 48000, seed = 1): [Float32Array, Float32Array] {
  const s = score(m, e)
  const b = BODY[m]
  const last = Math.max(...s.hits.map((h) => h.at + b.ring * (h.ring ?? 1)), ...(s.notes ?? []).map((n) => n.at + n.ring))
  const n = Math.ceil(((last + 230) / 1000) * rate)
  const l = new Float32Array(n), r = new Float32Array(n)
  for (const h of s.hits) {
    // The same touch reaches both ears, only slightly nearer to one of them.
    touch(l, b, h, random(seed * 97 + h.at + 3), rate, -1)
    touch(r, b, h, random(seed * 97 + h.at + 3), rate, 1)
  }
  level([l, r], s.loud, rate)
  if (s.notes?.length) {
    const nl = new Float32Array(n), nr = new Float32Array(n)
    for (const x of s.notes) { mallet(nl, x, random(seed + x.hz), rate); mallet(nr, x, random(seed + x.hz + 1), rate) }
    level([nl, nr], s.glow ?? s.loud, rate)
    for (let i = 0; i < n; i++) { l[i]! += nl[i]!; r[i]! += nr[i]! }
  }
  room(l, r, 0.2, rate)
  // Softens the very top, keeps the peaks in check, then fades to a true zero.
  const c = 1 - Math.exp((-2 * Math.PI * Math.min(rate * 0.4, 7500)) / rate)
  for (const x of [l, r]) { let y = 0; for (let i = 0; i < n; i++) x[i] = y += c * (x[i]! - y) }
  let peak = 0
  for (const x of [l, r]) for (const v of x) peak = Math.max(peak, Math.abs(v))
  const g = Math.min(1, PEAK / (peak || 1))
  const fade = Math.round(rate * 0.04)
  for (const x of [l, r]) for (let i = 0; i < n; i++) x[i]! *= g * Math.min(1, (n - 1 - i) / fade)
  return [l, r]
}
