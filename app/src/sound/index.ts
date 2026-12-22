import { getPrefs, type SoundSet } from '../prefs'
import { EVENTS, make, type SoundEvent } from './material'
export type { SoundEvent }

/** How many slightly different copies of each sound are kept, so repeated taps do not sound like a machine. */
const COPIES = 3
/** The sets were chosen by ear at 0.9; the default volume of 0.7 must sound the same. */
const GAIN = 0.9 / 0.7

let ctx: AudioContext | null = null
let out: GainNode | null = null
let muted = false
const ready = new Map<string, AudioBuffer>()
const turn = new Map<string, number>()
const live = new Set<AudioBufferSourceNode>()

/** Silence while a solve is running. */
export const setMuted = (m: boolean) => { muted = m }

/** Cuts off whatever is still sounding: used when sounds are switched off. */
export function hush() {
  for (const s of live) try { s.stop() } catch { /* already over */ }
  live.clear()
}

function buffer(ac: AudioContext, set: SoundSet, event: SoundEvent, copy: number): AudioBuffer {
  const key = `${set} ${event} ${copy}`
  let b = ready.get(key)
  if (!b) {
    const [l, r] = make(set, event, ac.sampleRate, copy + 1)
    b = ac.createBuffer(2, l.length, ac.sampleRate)
    b.getChannelData(0).set(l)
    b.getChannelData(1).set(r)
    ready.set(key, b)
  }
  return b
}

/** Prepares the chosen set piece by piece between other work, so that "stop" is never late. */
let warmed: SoundSet | null = null
function warm(ac: AudioContext) {
  const set = getPrefs().soundSet
  if (warmed === set) return
  warmed = set
  const jobs = Array.from({ length: COPIES }, (_, c) => EVENTS.map((e) => [e, c] as const)).flat()
  const step = () => {
    const j = jobs.shift()
    if (!j || warmed !== set) return
    if (muted) jobs.unshift(j) // a running solve is never disturbed
    else try { buffer(ac, set, j[0], j[1]) } catch { return }
    setTimeout(step, muted ? 500 : 12)
  }
  setTimeout(step, 30)
}

/** iPhone allows sound only after a touch, so the context is woken inside one. */
export function unlock() {
  if (!getPrefs().sound) return
  try {
    if (!ctx) {
      // On iPhone: do not stop the user's music, and stay silent when the ringer is off.
      const session = (navigator as { audioSession?: { type: string } }).audioSession
      if (session) session.type = 'ambient'
      ctx = new AudioContext({ latencyHint: 'interactive' })
    }
    if (ctx.state !== 'running') void ctx.resume().catch(() => {})
    warm(ctx)
  } catch { /* no audio on this device */ }
}

export function play(event: SoundEvent, set?: SoundSet) {
  const p = getPrefs()
  if (!p.sound || muted || !ctx) return
  try {
    if (ctx.state !== 'running') void ctx.resume().catch(() => {})
    if (!out) { out = ctx.createGain(); out.connect(ctx.destination) }
    out.gain.value = p.volume * GAIN
    const n = turn.get(event) ?? 0
    turn.set(event, (n + 1) % COPIES)
    const s = ctx.createBufferSource()
    s.buffer = buffer(ctx, set ?? p.soundSet, event, n)
    s.onended = () => live.delete(s)
    s.connect(out)
    s.start()
    live.add(s)
  } catch { /* sound is never worth an error */ }
}
