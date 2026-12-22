import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CasePic } from '../cube/pictures'
import { caseScramble } from '../cube/scramble'
import { BY_SET, SETS, type AlgCase } from '../data/algs'
import { useI18n, type Key } from '../i18n'
import { algOf, attempts, attemptsOf, casesOf, shared, statuses, store, useStore, type TrainSet } from '../store'
import { best, formatCs } from '../store/stats'
import { memoryOf, pickRefresh, scheduler, type Memory } from '../store/srs'
import type { Mode, Rating, Rec } from '../store/types'
import { AlgText, Btn, Dialog, Empty, Page, Seg } from '../ui/kit'
import { play } from '../sound'
import { CasePad, CaseStats, attemptCs } from './CaseTimer'
import './train.css'

const TRAIN_SETS: readonly TrainSet[] = ['base', 'learning', 'OLL', 'PLL', 'F2L', 'pick']
const setKey = (s: TrainSet): Key => `train.set.${s}`
interface Session { mode: Mode; cases: AlgCase[]; refresh?: boolean }
let remembered: { mode: Mode; set: TrainSet } = { mode: 'speed', set: 'base' }

function shuffle<T>(xs: readonly T[]): T[] {
  const a = [...xs]
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j]!, a[i]!] }
  return a
}

/** What is worth refreshing right now. */
export function useRefresh(): AlgCase[] {
  const srs = useStore(shared).srs
  const all = useStore(attempts)
  const st = useStore(statuses)
  const [list, setList] = useState<AlgCase[]>([])
  useEffect(() => {
    let live = true
    if (!srs) { setList([]); return }
    void scheduler().then((s) => {
      const now = Date.now()
      const mem = new Map<string, Memory>()
      for (const [id, a] of all) { const m = memoryOf(s, a.recog.map((r) => r.payload), now); if (m) mem.set(id, m) }
      if (live) setList(pickRefresh(mem, st, now))
    }).catch(() => {})
    return () => { live = false }
  }, [srs, all, st])
  return list
}

export function TrainScreen() {
  const { t } = useI18n()
  const [mode, setMode] = useState<Mode>(remembered.mode)
  const [set, setSet] = useState<TrainSet>(remembered.set)
  const [session, setSession] = useState<Session | null>(null)
  const [picking, setPicking] = useState(false)
  const rev = useStore(() => store.rev)
  const picked = useMemo(() => { const v = store.get<'setting'>('setting:trainPick')?.payload.value; return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [] }, [rev])
  const refresh = useRefresh()
  remembered = { mode, set }
  if (session) return session.mode === 'speed' ? <Speed s={session} onEnd={() => setSession(null)} /> : <Recognise s={session} onEnd={() => setSession(null)} />
  const cases = casesOf(set, picked)
  return (
    <Page title={t('nav.train')} narrow right={<Seg label={t('train.mode')} value={mode} onChange={setMode} options={[{ value: 'speed', label: t('train.speed') }, { value: 'recog', label: t('train.recog') }]} />}>
      <p className="muted">{t('train.explain')}</p>
      {refresh.length > 0 && (
        <div className="card row wrap between refresh">
          <div className="grow"><h2>{t('train.refresh', { n: refresh.length })}</h2><p className="muted small">{t('train.refreshNote')}</p></div>
          <Btn onClick={() => setSession({ mode: 'recog', cases: refresh, refresh: true })}>{t('train.refreshGo')}</Btn>
        </div>
      )}
      <section className="stack">
        <h2>{t('train.what')}</h2>
        <div className="choices" role="radiogroup" aria-label={t('train.what')}>
          {TRAIN_SETS.map((s) => {
            const n = casesOf(s, picked).length
            return (
              <button key={s} type="button" role="radio" aria-checked={set === s} className="choice" onClick={() => { play('toggle'); setSet(s); if (s === 'pick') setPicking(true) }}>
                <b>{t(setKey(s))}</b><span className="muted small">{s === 'pick' && !n ? t('train.choose') : t('train.count', { n })}</span>
              </button>
            )
          })}
        </div>
        {set === 'learning' && !cases.length && <p className="muted">{t('train.noLearning')}</p>}
        <div className="row wrap"><Btn kind="primary" size="big" icon="play" disabled={!cases.length} onClick={() => setSession({ mode, cases })}>{t('train.start')}</Btn>
          {set === 'pick' && <Btn size="big" kind="plain" onClick={() => setPicking(true)}>{t('train.change')}</Btn>}</div>
        <p className="muted small">{t(mode === 'speed' ? 'train.speedHow' : 'train.recogHow')}</p>
      </section>
      {picking && <Picker picked={picked} onClose={() => setPicking(false)} />}
    </Page>
  )
}

function Picker({ picked, onClose }: { picked: string[]; onClose: () => void }) {
  const { t, l } = useI18n()
  const [set, setSet] = useState<(typeof SETS)[number]>('OLL')
  const [ids, setIds] = useState(new Set(picked))
  const toggle = (id: string) => { play('toggle'); const n = new Set(ids); if (!n.delete(id)) n.add(id); setIds(n) }
  return (
    <Dialog open onClose={onClose} title={t('train.set.pick')} actions={<>
      <Btn kind="plain" onClick={() => setIds(new Set())}>{t('train.clear')}</Btn>
      <Btn kind="primary" onClick={() => { store.put('setting', { key: 'trainPick', value: [...ids] }, 'setting:trainPick'); onClose() }}>{t('train.done', { n: ids.size })}</Btn>
    </>}>
      <Seg label={t('algs.set')} value={set} onChange={setSet} options={SETS.map((s) => ({ value: s, label: s }))} />
      <div className="picker">
        {BY_SET[set].map((c) => <button key={c.id} type="button" aria-pressed={ids.has(c.id)} onClick={() => toggle(c.id)}><CasePic c={c} /><span>{l(c.name).replace(/^(OLL|F2L) /, '')}</span></button>)}
      </div>
    </Dialog>
  )
}

/* ---------- Hand speed ---------- */

function Speed({ s, onEnd }: { s: Session; onEnd: () => void }) {
  const { t, l } = useI18n()
  const [queue, setQueue] = useState(() => shuffle(s.cases))
  const [stay, setStay] = useState(s.cases.length === 1)
  const [last, setLast] = useState<{ c: AlgCase; cs: number; best: number } | null>(null)
  const c = queue[0]!
  const next = useCallback(() => setQueue((q) => {
    if (q.length > 1) return q.slice(1)
    const again = shuffle(s.cases)
    if (again.length > 1 && again[0] === q[0]) again.push(again.shift()!)
    return again
  }), [s.cases])
  const done = useCallback((r: Rec<'attempt'>) => {
    setLast({ c, cs: attemptCs(r), best: best(attemptsOf(c.id).speed.map(attemptCs))! })
    if (!stay) next()
  }, [c, stay, next])
  const { blocks } = algOf(c)
  return (
    <Page title={t('train.speed')} narrow right={<Btn onClick={onEnd}>{t('train.finish')}</Btn>}>
      <div className="drill hide-timing">
        <div className="drill-pic"><CasePic c={c} /></div>
        <div className="stack sm"><h2>{l(c.name)}</h2><AlgText blocks={blocks} variant="lg" /></div>
      </div>
      <CasePad key={c.id} caseId={c.id} mode="speed" onDone={done} />
      <div className="row between wrap hide-timing">
        <Seg label={t('train.after')} value={stay ? 'same' : 'next'} onChange={(v) => setStay(v === 'same')} options={[{ value: 'next', label: t('train.next') }, { value: 'same', label: t('train.same') }]} />
        <Btn kind="plain" icon="next" onClick={next} disabled={s.cases.length < 2}>{t('train.skip')}</Btn>
      </div>
      {last && <p className="muted hide-timing num" aria-live="polite">{t('train.last', { name: l(last.c.name), time: formatCs(last.cs), best: formatCs(last.best) })}</p>}
      <CaseStats caseId={c.id} mode="speed" full={false} />
    </Page>
  )
}

/* ---------- Recognition ---------- */

const RATINGS: readonly Rating[] = [1, 2, 3]

function Recognise({ s, onEnd }: { s: Session; onEnd: () => void }) {
  const { t, l } = useI18n()
  const [queue, setQueue] = useState(() => (s.refresh ? s.cases : shuffle(s.cases)))
  const [scramble, setScramble] = useState<string | null>(null)
  const [failed, setFailed] = useState(false)
  const [result, setResult] = useState<Rec<'attempt'> | null>(null)
  const ahead = useRef<{ id: string; p: Promise<string> } | null>(null)
  const c = queue[0]
  const total = s.cases.length

  const load = useCallback((x: AlgCase) => {
    if (ahead.current?.id === x.id) { const p = ahead.current.p; ahead.current = null; return p }
    return caseScramble(x)
  }, [])
  useEffect(() => {
    if (!c) return
    let live = true
    setScramble(null)
    setFailed(false)
    load(c).then((x) => { if (live) setScramble(x) }, () => { if (live) setFailed(true) })
    return () => { live = false }
  }, [queue, c, load])

  const rate = useCallback((r: Rating) => {
    if (!result) return
    play(r === 1 ? 'wrong' : 'right')
    store.patch<'attempt'>(result.id, { rating: r })
    setResult(null)
    setQueue((q) => {
      const rest = q.slice(1)
      if (rest.length || s.refresh) return rest
      const again = shuffle(s.cases)
      if (again.length > 1 && again[0] === q[0]) again.push(again.shift()!)
      return again
    })
  }, [result, s])
  useEffect(() => {
    if (!result) { return }
    // The key that has just stopped the timer is not an answer.
    const key = (e: KeyboardEvent) => { if (e.defaultPrevented) return; const n = Number(e.key); if (n >= 1 && n <= 3 && !e.repeat) rate(n as Rating) }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [result, rate])
  const done = useCallback((r: Rec<'attempt'>) => {
    setResult(r)
    const n = queue[1]
    if (n) { const p = caseScramble(n); p.catch(() => {}); ahead.current = { id: n.id, p } }
  }, [queue])

  if (!c) return <Page title={t('train.recog')} narrow><Empty action={<Btn kind="primary" onClick={onEnd}>{t('train.back')}</Btn>}>{t('train.refreshed', { n: total })}</Empty></Page>
  return (
    <Page title={t('train.recog')} narrow right={<div className="row">{s.refresh && <span className="muted num">{total - queue.length + 1} / {total}</span>}<Btn onClick={onEnd}>{t('train.finish')}</Btn></div>}>
      {!result ? (
        <>
          <div className="card stack sm hide-timing">
            <h3 className="muted">{t('train.doScramble')}</h3>
            <p className="scramble recog" translate="no">{failed ? t('train.failed') : scramble ?? <span className="muted">{t('timer.mixing')}</span>}</p>
            <p className="muted small">{t('train.holdCube')}</p>
          </div>
          <CasePad key={c.id} caseId={c.id} mode="recog" onDone={done} enabled={!!scramble} idle="0.00" />
          <p className="muted small hide-timing">{t(c.set === 'F2L' ? 'train.goalF2L' : c.set === 'OLL' ? 'train.goalOLL' : 'train.goalPLL')}</p>
        </>
      ) : (
        <>
          <div className="drill">
            <div className="drill-pic"><CasePic c={c} /></div>
            <div className="stack sm"><div className="row"><h2>{l(c.name)}</h2><span className="muted">{l(c.group)}</span></div><AlgText blocks={algOf(c).blocks} variant="lg" /></div>
          </div>
          <p className="recog-time num">{formatCs(attemptCs(result))}</p>
          <div className="stack sm"><h3 className="center">{t('train.howWas')}</h3>
            <div className="rates">{RATINGS.map((r) => <Btn key={r} size="big" onClick={() => rate(r)}>{t(`rate.${r}`)}</Btn>)}</div></div>
          <CaseStats caseId={c.id} mode="recog" full={false} />
        </>
      )}
    </Page>
  )
}
