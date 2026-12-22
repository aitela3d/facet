import { useCallback, useEffect, useState } from 'react'
import { apply, solved } from '../cube/model'
import { CubeNet } from '../cube/pictures'
import { nextScramble } from '../cube/scramble'
import { useI18n } from '../i18n'
import { setPrefs, usePrefs } from '../prefs'
import { play } from '../sound'
import { addSolve, solveCs, solves, store, useStore } from '../store'
import { AVERAGES, STAGES, STAGE_GUIDE, best, formatCs, formatMs, formatSolve, freshRecords, mean, rollingAverage, stageTimes, toCs, worstStage } from '../store/stats'
import type { Penalty, Rec } from '../store/types'
import { TimerFace } from '../timer/TimerFace'
import { useTimer } from '../timer/useTimer'
import type { Finish } from '../timer/machine'
import { Btn, Dialog, Switch, toast } from '../ui/kit'
import './timer.css'

/* Scrambles outlive the screen: leaving the timer and coming back keeps the current one. */
let line: string[] = []
let at = -1
let lastId: string | null = null
const listeners = new Set<() => void>()
const changed = () => listeners.forEach((f) => f())
let loading = false
async function forward() {
  if (at < line.length - 1) { at++; changed(); return }
  if (loading) return
  loading = true
  try {
    line = [...line.slice(-49), await nextScramble()]
    at = line.length - 1
  } finally { loading = false; changed() }
}
function useScramble() {
  const [, tick] = useState(0)
  useEffect(() => {
    const f = () => tick((n) => n + 1)
    listeners.add(f)
    if (at < 0) void forward().catch(() => {})
    return () => { listeners.delete(f) }
  }, [])
  return { scramble: line[at] ?? null, canBack: at > 0, back: () => { if (at > 0) { at--; changed() } }, next: () => void forward() }
}

const summary = () => {
  const cs = solveCs()
  return { count: cs.length, best: best(cs), mean: mean(cs), avg: AVERAGES.map((n) => { const a = rollingAverage(cs, n); return a[a.length - 1] ?? null }) }
}

/** Which records this solve has set. It is taken as the latest one even if the clock of another device runs ahead. */
function recordsOf(id: string) {
  const all = solves()
  const me = all.find((r) => r.id === id)
  return me ? freshRecords([...all.filter((r) => r !== me), me].map((r) => toCs(r.payload))) : []
}

export function TimerScreen() {
  const { t } = useI18n()
  const prefs = usePrefs()
  const { scramble, canBack, back, next } = useScramble()
  const sums = useStore(summary)
  const [shownId, setShownId] = useState(lastId)
  const pickLast = useCallback(() => (shownId ? store.get<'solve'>(shownId) : undefined), [shownId])
  const last = useStore(pickLast)
  // Counted anew after every edit: a DNF is not a record.
  const fresh = useStore(useCallback(() => (shownId ? recordsOf(shownId) : []), [shownId]))
  const config = { inspection: prefs.inspection, hold: prefs.hold, stages: prefs.stages }

  const finish = useCallback((f: Finish) => {
    const rec = addSolve({ at: Date.now(), ms: f.ms, penalty: f.penalty, scramble: line[at] ?? '', ...(f.splits ? { splits: f.splits } : {}) })
    lastId = rec.id
    setShownId(rec.id)
    const news = recordsOf(rec.id)
    play(news.length ? 'record' : 'stop')
    // The used scramble stays reachable with "previous".
    at = line.length - 1
    void forward()
  }, [])
  const { state, area } = useTimer(config, finish, scramble !== null)

  const shown = last && !last.deleted ? last : undefined
  const isRecord = !!shown && fresh.length > 0
  return (
    <div className="timer-screen" {...area}>
      <h1 className="vh">{t('nav.timer')}</h1>
      <div className="timer-top hide-timing">
        <div className="timer-switches">
          <label className="row small"><span>{t('timer.inspection')}</span><Switch value={prefs.inspection} onChange={(inspection) => setPrefs({ inspection })} label={t('timer.inspection')} /></label>
          <label className="row small"><span>{t('timer.stages')}</span><Switch value={prefs.stages} onChange={(stages) => setPrefs({ stages })} label={t('timer.stages')} /></label>
        </div>
        <div className="scramble-box">
          <p className="scramble" translate="no" aria-label={t('timer.scramble')}>{scramble ?? <span className="muted">{t('timer.mixing')}</span>}</p>
          <div className="scramble-net">{scramble && <CubeNet state={apply(solved(), scramble)} title={t('timer.net')} />}</div>
        </div>
        <div className="row scramble-tools">
          <Btn kind="plain" size="sm" icon="back" disabled={!canBack} onClick={back}>{t('timer.prev')}</Btn>
          <Btn kind="plain" size="sm" icon="refresh" disabled={!scramble} onClick={next}>{t('timer.new')}</Btn>
        </div>
      </div>

      <div className="timer-mid">
        <TimerFace state={state} config={config} hideTime={prefs.hideTime} idle={shown ? formatSolve(shown.payload) : '0.00'} idleClass={isRecord ? 'record' : ''} />
        <div className="after hide-timing">
          {isRecord && <p className="record-line">{t('timer.record', { what: fresh.map((r) => (r === 'single' ? t('stat.single') : `ao${r}`)).join(', ') })}</p>}
          {shown && <SolveTools rec={shown} />}
          {shown?.payload.splits && <StageBar splits={shown.payload.splits} />}
        </div>
      </div>

      <dl className="timer-stats hide-timing">
        <Stat label={t('stat.best')} value={formatCs(sums.best)} hot={isRecord && fresh.includes('single')} />
        <Stat label={t('stat.mean')} value={formatCs(sums.mean)} />
        {AVERAGES.map((n, i) => <Stat key={n} label={`ao${n}`} value={formatCs(sums.avg[i])} hot={isRecord && fresh.includes(n)} />)}
      </dl>
    </div>
  )
}

export const Stat = ({ label, value, hot, note }: { label: string; value: string; hot?: boolean; note?: string }) => (
  <div className={`stat ${hot ? 'hot' : ''}`}><dt>{label}</dt><dd className="num">{value}</dd>{note && <dd className="stat-note num">{note}</dd>}</div>
)

export function removeSolve(id: string, t: ReturnType<typeof useI18n>['t']) {
  store.setDeleted(id, true)
  toast(t('solve.deleted'), { label: t('undo'), run: () => store.setDeleted(id, false) })
}

export function SolveTools({ rec, onDelete }: { rec: Rec<'solve'>; onDelete?: () => void }) {
  const { t } = useI18n()
  const [note, setNote] = useState<string | null>(null)
  const p = rec.payload.penalty
  const set = (x: Penalty) => store.patch<'solve'>(rec.id, { penalty: p === x ? 0 : x })
  return (
    <>
      <div className="row wrap solve-tools">
        <Btn size="sm" on={p === 2} aria-pressed={p === 2} onClick={() => set(2)}>+2</Btn>
        <Btn size="sm" on={p === 'DNF'} aria-pressed={p === 'DNF'} onClick={() => set('DNF')}>DNF</Btn>
        <Btn size="sm" icon="note" on={!!rec.payload.note} aria-label={t('solve.note')} onClick={() => setNote(rec.payload.note ?? '')} />
        <Btn size="sm" icon="trash" aria-label={t('delete')} onClick={() => { removeSolve(rec.id, t); onDelete?.() }} />
      </div>
      {rec.payload.note && <p className="muted small solve-note">{rec.payload.note}</p>}
      <Dialog open={note !== null} onClose={() => setNote(null)} title={t('solve.note')} actions={<>
        <Btn kind="plain" onClick={() => setNote(null)}>{t('cancel')}</Btn>
        <Btn kind="primary" onClick={() => { store.patch<'solve'>(rec.id, { note: note?.trim() || undefined }); setNote(null) }}>{t('save')}</Btn>
      </>}>
        <textarea className="field" rows={3} maxLength={500} autoFocus value={note ?? ''} placeholder={t('solve.notePlaceholder')} onChange={(e) => setNote(e.target.value)} />
      </Dialog>
    </>
  )
}

export function StageBar({ splits }: { splits: readonly number[] }) {
  const { t, num } = useI18n()
  const { stageGoal } = usePrefs()
  const times = stageTimes(splits)
  const total = splits[splits.length - 1]! || 1
  const worst = worstStage(times, stageGoal)
  const guide = STAGE_GUIDE[stageGoal]
  return (
    <div className="stages" data-no-timer>
      <div className="stage-bar" aria-hidden="true">{times.map((x, i) => x > 0 && <span key={i} data-i={i} style={{ flexGrow: x / total }} />)}</div>
      <div className="stage-list">
        {STAGES.map((s, i) => (
          <div key={s}><span className="stage-name"><i data-i={i} />{t(`stage.${s}`)}</span><b className="num">{times[i] ? formatMs(times[i]!) : t('stage.skip')}</b><span className="muted num">{num(guide[i]!)} {t('sec')}</span></div>
        ))}
      </div>
      <p>{worst ? t('stage.worst', { stage: t(`stage.${worst.stage}`), loss: num(worst.lossMs / 1000) }) : t('stage.fine')}</p>
      <button type="button" className="muted small stage-goal" onClick={() => { play('toggle'); setPrefs({ stageGoal: stageGoal === 30 ? 20 : 30 }) }}>{t('stage.guide', { goal: stageGoal })}</button>
    </div>
  )
}
