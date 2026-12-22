import { useCallback, useEffect, useRef, useState } from 'react'
import { play, setMuted, unlock } from '../sound'
import { IDLE, step, type Config, type Finish, type Phase, type TimerEvent, type TimerState } from './machine'

const isField = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))
const isControl = (el: EventTarget | null) => el instanceof Element && !!el.closest('button, a, input, textarea, select, dialog, [data-no-timer]')

// A tap that stopped the timer must not also press what appears under the finger, even if the screen has changed.
let quietUntil = 0
if (typeof window !== 'undefined') window.addEventListener('click', (e) => { if (e.isTrusted && e.timeStamp < quietUntil) { e.preventDefault(); e.stopPropagation() } }, { capture: true })

let lock: WakeLockSentinel | null = null
async function keepAwake(on: boolean) {
  try {
    if (on && !lock && 'wakeLock' in navigator) {
      lock = await navigator.wakeLock.request('screen')
      lock.addEventListener('release', () => { lock = null })
    } else if (!on && lock) { await lock.release(); lock = null }
  } catch { lock = null /* not available or battery saver */ }
}

export interface TimerApi {
  state: TimerState
  phase: Phase
  /** Put on the free area where a finger starts the timer. */
  area: { onPointerDown: (e: React.PointerEvent) => void }
}

/** Connects the timer rules to the keyboard, fingers, sounds and the screen. */
export function useTimer(config: Config, onFinish: (f: Finish) => void, enabled = true): TimerApi {
  const [state, setState] = useState<TimerState>(IDLE)
  const cur = useRef(state)
  const props = useRef({ config, onFinish, enabled })
  props.current = { config, onFinish, enabled }
  const held = useRef<string | null>(null)
  const from = useRef({ x: 0, y: 0 })

  const send = useCallback((type: TimerEvent['type'], at: number) => {
    const before = cur.current
    const { state: next, finish } = step(before, { type, at }, props.current.config)
    if (next === before) return
    cur.current = next
    setState(next)
    if (next.phase !== before.phase) {
      if (next.phase === 'ready' && props.current.config.hold > 0) play('ready')
      setMuted(next.phase === 'running')
      const active = next.phase === 'running' || next.phase === 'inspecting' || next.phase === 'ready' || next.phase === 'holding'
      void keepAwake(active)
      document.documentElement.toggleAttribute('data-timing', next.phase === 'running')
    }
    if (finish) { quietUntil = next.lockUntil; props.current.onFinish(finish) }
  }, [])

  useEffect(() => {
    const running = () => cur.current.phase === 'running'
    const busy = () => cur.current.phase !== 'idle' && cur.current.phase !== 'stopped'
    const keydown = (e: KeyboardEvent) => {
      if (e.metaKey && !running()) return
      if (busy() && e.code === 'Escape') { e.preventDefault(); held.current = null; send('cancel', e.timeStamp); return }
      if (running()) {
        e.preventDefault()
        if (e.repeat) return
        held.current = e.code
        send('down', e.timeStamp)
        return
      }
      if (e.code !== 'Space' || !props.current.enabled || isField(e.target) || document.querySelector('dialog[open]')) return
      e.preventDefault()
      if (e.repeat || held.current) return
      unlock()
      // Otherwise the focused button would be pressed together with the timer.
      if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
      held.current = e.code
      send('down', e.timeStamp)
    }
    const keyup = (e: KeyboardEvent) => {
      // While Cmd is down, macOS does not report other keys going up: letting go of Cmd counts for them.
      if (held.current === null || (e.code !== held.current && !(e.key === 'Meta' && !held.current.startsWith('p')))) return
      e.preventDefault()
      held.current = null
      send('up', e.timeStamp)
    }
    // While the timer runs, any touch or click anywhere stops it.
    const down = (e: PointerEvent) => {
      if (!running()) return
      e.preventDefault()
      e.stopPropagation()
      held.current = `p${e.pointerId}`
      send('down', e.timeStamp)
    }
    const up = (e: PointerEvent) => {
      if (held.current !== `p${e.pointerId}`) return
      held.current = null
      // A swipe is not a tap: it does not start the inspection.
      const swipe = cur.current.phase === 'pressed' && Math.hypot(e.clientX - from.current.x, e.clientY - from.current.y) > 24
      send(swipe ? 'cancel' : 'up', e.timeStamp)
    }
    const cancel = (e: PointerEvent) => {
      if (held.current !== `p${e.pointerId}`) return
      held.current = null
      const p = cur.current.phase
      // A finger taken over by the system must not start a solve.
      if (p === 'stopped' || p === 'running') send('up', e.timeStamp)
      else send('cancel', e.timeStamp)
    }
    const blur = () => { if (cur.current.phase === 'holding' || cur.current.phase === 'ready' || cur.current.phase === 'pressed') { held.current = null; send('cancel', performance.now()) } }
    const o = { capture: true }
    window.addEventListener('keydown', keydown, o)
    window.addEventListener('keyup', keyup, o)
    window.addEventListener('pointerdown', down, o)
    window.addEventListener('pointerup', up, o)
    window.addEventListener('pointercancel', cancel, o)
    window.addEventListener('blur', blur)
    return () => {
      window.removeEventListener('keydown', keydown, o)
      window.removeEventListener('keyup', keyup, o)
      window.removeEventListener('pointerdown', down, o)
      window.removeEventListener('pointerup', up, o)
      window.removeEventListener('pointercancel', cancel, o)
      window.removeEventListener('blur', blur)
      document.documentElement.removeAttribute('data-timing')
      setMuted(false)
      void keepAwake(false)
    }
  }, [send])

  // Frames only move the picture; the result is always counted from event times.
  const { phase, inspectFrom } = state
  useEffect(() => {
    if (phase !== 'holding' && inspectFrom === null) return
    if (phase === 'running' || phase === 'stopped') return
    let raf = 0
    let last = performance.now()
    const frame = () => {
      const now = performance.now()
      if (inspectFrom !== null && props.current.config.inspection) {
        if (last - inspectFrom < 8000 && now - inspectFrom >= 8000) play('inspect8')
        if (last - inspectFrom < 12000 && now - inspectFrom >= 12000) play('inspect12')
      }
      last = now
      send('tick', now)
      raf = requestAnimationFrame(frame)
    }
    raf = requestAnimationFrame(frame)
    return () => cancelAnimationFrame(raf)
  }, [phase, inspectFrom, send])

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' || !e.isPrimary || !props.current.enabled || isControl(e.target)) return
    const p = cur.current.phase
    if (p === 'running' || p === 'stopped') return // handled above
    unlock()
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    held.current = `p${e.pointerId}`
    from.current = { x: e.clientX, y: e.clientY }
    send('down', e.timeStamp)
  }, [send])

  return { state, phase, area: { onPointerDown } }
}
