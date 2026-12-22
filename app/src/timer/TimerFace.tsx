import { useEffect, useRef } from 'react'
import { useI18n } from '../i18n'
import { STAGES, formatMs } from '../store/stats'
import { inspectionPenalty, type Config, type TimerState } from './machine'

const TOUCH = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches

/** Big digits. Everything that moves is written straight to the page, without re-rendering. */
export function TimerFace({ state, config, hideTime = false, idle, idleClass = '', hint = true }: { state: TimerState; config: Config; hideTime?: boolean; idle: string; idleClass?: string; hint?: boolean }) {
  const { t } = useI18n()
  const ref = useRef<HTMLDivElement>(null)
  const { phase, inspectFrom, startAt, splits } = state
  const hidden = t('timer.hidden')
  useEffect(() => {
    const el = ref.current!
    const show = (s: string) => { if (el.textContent !== s) el.textContent = s }
    const paint = () => {
      const now = performance.now()
      if (phase === 'running') show(hideTime ? hidden : formatMs(Math.max(0, now - startAt)))
      else if (inspectFrom !== null && phase !== 'stopped') {
        const p = inspectionPenalty(now - inspectFrom)
        show(p === 'DNF' ? 'DNF' : p === 2 ? '+2' : String(Math.ceil(Math.max(0, 15000 - (now - inspectFrom)) / 1000)))
      } else if (phase === 'holding' || phase === 'ready') show('0.00')
      else show(idle)
    }
    paint()
    if (phase === 'idle' || phase === 'stopped' || phase === 'pressed') return
    let raf = 0
    const loop = () => { paint(); raf = requestAnimationFrame(loop) }
    raf = requestAnimationFrame(loop)
    return () => cancelAnimationFrame(raf)
  }, [phase, inspectFrom, startAt, hideTime, hidden, idle])

  const label =
    phase === 'holding' ? t('timer.hold')
    : phase === 'ready' ? t('timer.release')
    : phase === 'running' ? (config.stages ? t(`stage.${STAGES[splits.length]!}`) : '')
    : phase === 'inspecting' || phase === 'pressed' ? t(TOUCH ? 'timer.inspectTouch' : 'timer.inspectKey')
    : hint ? t(config.inspection ? (TOUCH ? 'timer.idleInspectTouch' : 'timer.idleInspectKey') : TOUCH ? 'timer.idleTouch' : 'timer.idleKey') : ''
  return (
    <div className={`face ${phase} ${phase === 'idle' || phase === 'stopped' ? idleClass : ''} ${phase === 'running' && hideTime ? 'words' : ''}`}>
      <div className="digits num" ref={ref} role="timer" aria-live="off" />
      <div className="face-label">{label || ' '}</div>
    </div>
  )
}
