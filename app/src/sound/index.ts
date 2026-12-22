import { getPrefs, type SoundSet } from '../prefs'

export type SoundEvent = 'press' | 'toggle' | 'ready' | 'stop' | 'record' | 'right' | 'wrong' | 'inspect8' | 'inspect12'

/** One soft tone: start Hz, end Hz, length ms, attack ms, level 0..1, delay ms, noise share 0..1. */
export interface Tone { from: number; to: number; ms: number; attack: number; level: number; at?: number; noise?: number; type?: OscillatorType }

const LIMIT = 10 ** (-24 / 20) // the loudest any sound may get: -24 dBFS
export const LOWPASS = 1800

interface Voice { base: number; drop: number; ms: number; attack: number; noise: number; type: OscillatorType }
const VOICE: Record<SoundSet, Voice> = {
  stone: { base: 300, drop: 0.62, ms: 58, attack: 4, noise: 0.35, type: 'sine' },
  wood: { base: 210, drop: 0.8, ms: 92, attack: 5, noise: 0.14, type: 'triangle' },
  drop: { base: 420, drop: 1.55, ms: 84, attack: 7, noise: 0, type: 'sine' },
}

/** Pure description of every sound, so limits can be tested without audio hardware. */
export function design(set: SoundSet, event: SoundEvent): Tone[] {
  const v = VOICE[set]
  const tone = (pitch: number, level: number, len = 1, at = 0): Tone => ({
    from: v.base * pitch, to: v.base * pitch * v.drop, ms: Math.min(140, Math.max(40, v.ms * len)),
    attack: v.attack, level, at, noise: v.noise, type: v.type,
  })
  switch (event) {
    case 'press': return [tone(1, 0.5, 0.75)]
    case 'toggle': return [tone(1.18, 0.5, 0.8)]
    case 'ready': return [tone(1.5, 0.6)]
    case 'stop': return [tone(0.8, 0.95, 1.4)]
    case 'record': return [tone(1, 0.8, 1.3), tone(1.25, 0.8, 1.3, 105), tone(1.5, 0.9, 1.5, 210)]
    case 'right': return [tone(1.2, 0.7), tone(1.5, 0.7, 1, 75)]
    case 'wrong': return [tone(0.72, 0.8, 1.4)]
    case 'inspect8': return [tone(1.33, 0.9, 1.1)]
    case 'inspect12': return [tone(1.6, 0.9, 1.1), tone(1.6, 0.9, 1.1, 130)]
  }
}

let ctx: AudioContext | null = null
let noise: AudioBuffer | null = null
let muted = false
/** Silence while a solve is running. */
export const setMuted = (m: boolean) => { muted = m }

/** iPhone allows sound only after a touch, so the context is woken inside one. */
export function unlock() {
  if (!getPrefs().sound) return
  try {
    ctx ??= new AudioContext({ latencyHint: 'interactive' })
    if (ctx.state !== 'running') void ctx.resume().catch(() => {})
  } catch { /* no audio on this device */ }
}

export function play(event: SoundEvent, opts: { set?: SoundSet; force?: boolean } = {}) {
  const p = getPrefs()
  if ((!p.sound && !opts.force) || (muted && !opts.force)) return
  if (opts.force && !ctx) try { ctx = new AudioContext() } catch { return }
  if (!ctx) return
  if (ctx.state !== 'running') void ctx.resume().catch(() => {})
  try { render(ctx, ctx.destination, design(opts.set ?? p.soundSet, event), p.volume, ctx.currentTime + 0.002) } catch { /* sound is never worth an error */ }
}

export function render(ac: BaseAudioContext, out: AudioNode, tones: Tone[], volume: number, t0: number) {
  const low = ac.createBiquadFilter()
  low.type = 'lowpass'
  low.frequency.value = LOWPASS
  low.Q.value = 0.5
  low.connect(out)
  for (const n of tones) {
    const t = t0 + (n.at ?? 0) / 1000
    const end = t + n.ms / 1000
    const env = ac.createGain()
    // Tone and noise shares add up to one, so their sum never exceeds the limit.
    env.gain.setValueAtTime(0, t)
    env.gain.linearRampToValueAtTime(n.level * volume * LIMIT, t + n.attack / 1000)
    env.gain.setTargetAtTime(0, t + n.attack / 1000, (n.ms - n.attack) / 1000 / 4.5)
    env.gain.linearRampToValueAtTime(0, end)
    env.connect(low)
    const share = n.noise ?? 0
    const osc = ac.createOscillator()
    osc.type = n.type ?? 'sine'
    osc.frequency.setValueAtTime(n.from, t)
    osc.frequency.exponentialRampToValueAtTime(n.to, end)
    const og = ac.createGain()
    og.gain.value = 1 - share
    osc.connect(og).connect(env)
    osc.start(t)
    osc.stop(end)
    if (share > 0) {
      if (!noise || noise.sampleRate !== ac.sampleRate) {
        noise = ac.createBuffer(1, Math.ceil(ac.sampleRate * 0.15), ac.sampleRate)
        const d = noise.getChannelData(0)
        for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1
      }
      const src = ac.createBufferSource()
      src.buffer = noise
      const ng = ac.createGain()
      ng.gain.value = share
      const nf = ac.createBiquadFilter()
      nf.type = 'lowpass'
      nf.frequency.value = 700
      src.connect(nf).connect(ng).connect(env)
      src.start(t)
      src.stop(end)
    }
  }
}
