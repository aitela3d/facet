import { useCallback } from 'react'
import { useI18n } from '../i18n'
import { usePrefs } from '../prefs'
import { play } from '../sound'
import { addAttempt, attemptsOf, store, useStore } from '../store'
import { AVERAGES, best, currentAverage, formatCs, mean } from '../store/stats'
import type { Attempt, Mode, Rec } from '../store/types'
import { TimerFace } from '../timer/TimerFace'
import { useTimer } from '../timer/useTimer'
import type { Finish } from '../timer/machine'
import { Icon, toast } from '../ui/kit'
import { TimeChart } from '../ui/charts'
import { Stat } from './Timer'
import './timer.css'

export const attemptCs = (r: Rec<'attempt'>) => Math.floor(r.payload.ms / 10)

/** Hold, release, press: the same timer as for solves, without inspection. */
export function CasePad({ caseId, mode, onDone, enabled = true, idle }: { caseId: string; mode: Mode; onDone?: (r: Rec<'attempt'>) => void; enabled?: boolean; idle?: string }) {
  const prefs = usePrefs()
  const config = { inspection: false, hold: prefs.hold, stages: false }
  const finish = useCallback((f: Finish) => {
    const before = best(attemptsOf(caseId)[mode].map(attemptCs))
    const rec = addAttempt({ at: Date.now(), caseId, mode, ms: f.ms } satisfies Attempt)
    play(before !== null && attemptCs(rec) < before ? 'record' : 'stop')
    onDone?.(rec)
  }, [caseId, mode, onDone])
  const { state, area } = useTimer(config, finish, enabled)
  const list = useStore(useCallback(() => attemptsOf(caseId)[mode], [caseId, mode]))
  const last = list[list.length - 1]
  return (
    <div className={`pad ${enabled ? '' : 'off'}`} {...area}>
      <TimerFace state={state} config={config} idle={idle ?? (last ? formatCs(attemptCs(last)) : '0.00')} hint={enabled} />
    </div>
  )
}

export function CaseStats({ caseId, mode, full = true }: { caseId: string; mode: Mode; full?: boolean }) {
  const { t, lang } = useI18n()
  const list = useStore(useCallback(() => attemptsOf(caseId)[mode], [caseId, mode]))
  const cs = list.map(attemptCs)
  const when = (at: number) => new Date(at).toLocaleString(lang, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
  return (
    <div className="stack hide-timing">
      <dl className="case-stats">
        <Stat label={t('col.best')} value={formatCs(best(cs))} />
        <Stat label={t('stat.mean')} value={formatCs(mean(cs))} />
        {AVERAGES.slice(0, 2).map((n) => <Stat key={n} label={`ao${n}`} value={formatCs(currentAverage(cs, n))} />)}
        <Stat label={t('stat.attempts')} value={String(cs.length)} />
      </dl>
      {full && cs.length > 1 && <TimeChart points={cs} height={150} label={t('stat.trend')} tip={(i) => <><b>{formatCs(cs[i])}</b><br />{when(list[i]!.payload.at)}</>} />}
      {full && cs.length > 0 && (
        <div>
          <h3 style={{ marginBottom: 8 }}>{t('stat.recent')}</h3>
          <ul className="attempts">
            {list.slice(-12).reverse().map((r) => (
              <li key={r.id}><b className="num">{formatCs(attemptCs(r))}</b><span className="muted small grow">{when(r.payload.at)}</span>
                <button type="button" className="mini" aria-label={t('delete')} onClick={() => { store.setDeleted(r.id, true); toast(t('attempt.deleted'), { label: t('undo'), run: () => store.setDeleted(r.id, false) }) }}><Icon name="close" /></button></li>
            ))}
          </ul>
        </div>
      )}
    </div>
  )
}

