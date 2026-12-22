import type { Penalty } from '../store/types'

/**
 * Timer rules without any screen or clock: every event brings its own time in ms.
 * idle → (press) → inspecting → holding → ready → running → stopped
 */
export type Phase = 'idle' | 'pressed' | 'inspecting' | 'holding' | 'ready' | 'running' | 'stopped'
export interface Config { inspection: boolean; hold: number; stages: boolean }
export interface TimerState {
  phase: Phase
  downAt: number
  inspectFrom: number | null
  startAt: number
  splits: number[]
  /** Until then new presses are ignored, so that a double tap at the end starts nothing. */
  lockUntil: number
}
export interface Finish { ms: number; penalty: Penalty; splits?: number[] }
export type TimerEvent = { type: 'down' | 'up' | 'tick' | 'cancel'; at: number }

export const IDLE: TimerState = { phase: 'idle', downAt: 0, inspectFrom: null, startAt: 0, splits: [], lockUntil: 0 }
export const DOUBLE = 350
export const LOCK = 500
export const STAGE_COUNT = 4

/** Up to 15 s is fine, up to 17 s costs two seconds, later is a DNF. */
export function inspectionPenalty(ms: number): Penalty {
  return ms > 17000 ? 'DNF' : ms > 15000 ? 2 : 0
}

export function step(s: TimerState, e: TimerEvent, c: Config): { state: TimerState; finish?: Finish } {
  const { at } = e
  if (e.type === 'cancel') return { state: { ...IDLE, lockUntil: s.phase === 'idle' ? 0 : at + 150 } }
  switch (s.phase) {
    case 'idle':
      if (e.type !== 'down' || at < s.lockUntil) return { state: s }
      if (c.inspection) return { state: { ...IDLE, phase: 'pressed', downAt: at } }
      return { state: { ...IDLE, phase: c.hold === 0 ? 'ready' : 'holding', downAt: at } }
    case 'pressed':
      return e.type === 'up' ? { state: { ...s, phase: 'inspecting', inspectFrom: at } } : { state: s }
    case 'inspecting':
      return e.type === 'down' ? { state: { ...s, phase: c.hold === 0 ? 'ready' : 'holding', downAt: at } } : { state: s }
    case 'holding':
      if (at - s.downAt >= c.hold && (e.type === 'tick' || e.type === 'up')) {
        const ready: TimerState = { ...s, phase: 'ready' }
        return e.type === 'up' ? step(ready, e, c) : { state: ready }
      }
      if (e.type === 'up') return { state: s.inspectFrom === null ? IDLE : { ...s, phase: 'inspecting' } }
      return { state: s }
    case 'ready':
      return e.type === 'up' ? { state: { ...s, phase: 'running', startAt: at, splits: [] } } : { state: s }
    case 'running': {
      if (e.type !== 'down') return { state: s }
      const ms = Math.max(0, at - s.startAt)
      if (!c.stages) return end(s, at, ms, undefined)
      const prev = s.splits[s.splits.length - 1]
      // A second quick press: this stage was skipped, its split repeats the previous one.
      const skip = prev !== undefined && at - s.downAt < DOUBLE
      const splits = [...s.splits, skip ? prev : ms]
      if (splits.length < STAGE_COUNT) return { state: { ...s, splits, downAt: at } }
      return end(s, at, splits[STAGE_COUNT - 1]!, splits)
    }
    case 'stopped':
      return e.type === 'up' || at >= s.lockUntil ? { state: { ...IDLE, lockUntil: s.lockUntil } } : { state: s }
  }
}

function end(s: TimerState, at: number, ms: number, splits: number[] | undefined): { state: TimerState; finish: Finish } {
  const penalty = s.inspectFrom === null ? 0 : inspectionPenalty(s.startAt - s.inspectFrom)
  return { state: { ...IDLE, phase: 'stopped', lockUntil: at + LOCK }, finish: { ms, penalty, ...(splits ? { splits } : {}) } }
}
