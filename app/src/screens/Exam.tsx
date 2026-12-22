import { useCallback, useEffect, useState } from 'react'
import { CasePic, MovePic } from '../cube/pictures'
import { CASE_BY_ID } from '../data/algs'
import { useI18n } from '../i18n'
import { ALG_LEVELS, MOVE_LEVELS, algPool, algQuestions, moveQuestions, shuffled, type AlgLevel, type MoveLevel, type Question } from '../learn/exam'
import { play } from '../sound'
import { algOf, statusOf, store, useStore } from '../store'
import { AlgText, Btn, Page } from '../ui/kit'

export type ExamKind = `moves-${MoveLevel}` | `algs-${AlgLevel}`
export const EXAMS: readonly ExamKind[] = [...MOVE_LEVELS.map((l) => `moves-${l}` as const), ...ALG_LEVELS.map((l) => `algs-${l}` as const)]
const known = (id: string) => statusOf(id) === 'known'

export function make(kind: ExamKind): Question[] {
  const [type, level] = kind.split('-') as [string, string]
  return type === 'moves' ? moveQuestions(level as MoveLevel) : algQuestions(algPool(level as AlgLevel, known))
}
export const examReady = (kind: ExamKind) => kind !== 'algs-known' || algPool('known', known).length >= 4
export function bestExam(kind: ExamKind): number | null {
  const xs = store.all('exam').filter((r) => r.payload.kind === kind && r.payload.total > 0).map((r) => Math.round((r.payload.score / r.payload.total) * 100))
  return xs.length ? Math.max(...xs) : null
}

const Pic = ({ id }: { id: string }) => { const c = CASE_BY_ID.get(id); return c ? <CasePic c={c} /> : <MovePic move={id} title="" /> }
const Text = ({ id, big }: { id: string; big?: boolean }) => {
  const c = CASE_BY_ID.get(id)
  return c ? <AlgText blocks={algOf(c).blocks} variant={big ? 'lg' : ''} /> : <span className={big ? 'move-big' : 'move-text'} translate="no">{id}</span>
}

export function ExamScreen({ kind }: { kind: ExamKind }) {
  const [run, setRun] = useState(0)
  return <Run key={run} kind={kind} again={() => setRun(run + 1)} />
}

function Run({ kind, again }: { kind: ExamKind; again: () => void }) {
  const { t, l } = useI18n()
  const [first] = useState(() => make(kind))
  const [queue, setQueue] = useState(first)
  const [picked, setPicked] = useState<string | null>(null)
  const [missed, setMissed] = useState<{ q: Question; picked: string }[]>([])
  const [asked, setAsked] = useState(0)
  const top = useStore(useCallback(() => bestExam(kind), [kind]))
  const q = queue[0]
  const total = first.length
  const repeat = asked >= total

  const answer = useCallback((o: string) => {
    if (!q || picked !== null) return
    const ok = o === q.answer
    play(ok ? 'right' : 'wrong')
    setPicked(o)
    if (!ok && !repeat) setMissed((m) => [...m, { q, picked: o }])
    // The result is saved right after the last main question: repeats do not change it.
    if (asked === total - 1) store.put('exam', { at: Date.now(), kind, score: total - missed.length - (ok ? 0 : 1), total })
  }, [q, picked, repeat, asked, total, kind, missed.length])
  const next = useCallback(() => {
    if (!q || picked === null) return
    const rest = queue.slice(1)
    if (picked !== q.answer) rest.push({ ...q, id: `${q.id}+`, options: shuffled(q.options) })
    setQueue(rest)
    setAsked(asked + 1)
    setPicked(null)
  }, [q, picked, queue, asked])
  useEffect(() => {
    if (picked === null || picked !== q?.answer) return
    const id = setTimeout(next, 650)
    return () => clearTimeout(id)
  }, [picked, q, next])
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey) return
      const n = Number(e.key)
      if (picked === null && q && n >= 1 && n <= q.options.length) answer(q.options[n - 1]!)
      else if (picked !== null && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); next() }
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [picked, q, answer, next])

  const title = t(`exam.${kind}`)
  if (!q) {
    const pct = Math.round(((total - missed.length) / total) * 100)
    return (
      <Page title={title} back="#/learn" narrow>
        <div className="exam-result"><p className="num">{pct}%</p><p>{t('exam.score', { n: total - missed.length, total })}</p>{top !== null && <p className="muted">{t('exam.best', { n: top })}</p>}</div>
        <div className="row wrap" style={{ justifyContent: 'center' }}><Btn kind="primary" size="big" onClick={again}>{t('exam.again')}</Btn><a className="btn big" href="#/learn">{t('exam.end')}</a></div>
        {missed.length > 0 && <section className="stack"><h2>{t('exam.mistakes')}</h2>
          <div className="list">{missed.map((m, i) => (
            <div className="li mistake" key={i}>
              <span className="mistake-pic"><Pic id={m.q.answer} /></span>
              <div className="stack sm grow">{CASE_BY_ID.has(m.q.answer) && <b>{l(CASE_BY_ID.get(m.q.answer)!.name)}</b>}<div><Text id={m.q.answer} /></div>
                <div className="muted small row wrap">{t('exam.yours')}{m.q.ask === 'picture' ? <Text id={m.picked} /> : <span className="mistake-wrong"><Pic id={m.picked} /></span>}</div></div>
            </div>))}</div></section>}
      </Page>
    )
  }
  const pics = q.ask === 'text'
  return (
    <Page title={title} back="#/learn" narrow right={<span className="muted num">{repeat ? t('exam.repeat', { n: queue.length }) : `${asked + 1} / ${total}`}</span>}>
      <div className="exam-bar" aria-hidden="true"><span style={{ width: `${Math.min(100, (asked / total) * 100)}%` }} /></div>
      <div className={`exam-ask ${pics ? '' : 'pic-ask'}`}>{pics ? <Text id={q.answer} big /> : <Pic id={q.answer} />}</div>
      <h3 className="center muted">{t(pics ? 'exam.choosePic' : kind.startsWith('moves') ? 'exam.chooseMove' : 'exam.chooseAlg')}</h3>
      <div className={`exam-options ${pics ? 'pics' : kind.startsWith('moves') ? 'moves' : ''}`}>
        {q.options.map((o, i) => {
          const mark = picked === null ? '' : o === q.answer ? 'right' : o === picked ? 'wrong' : 'dim'
          return <button key={o} type="button" className={`exam-option ${mark}`} disabled={picked !== null} aria-label={pics ? t('exam.option', { n: i + 1 }) : undefined} onClick={() => answer(o)}>{pics ? <Pic id={o} /> : <Text id={o} />}<span className="exam-key" aria-hidden="true">{mark === 'right' ? '✓' : mark === 'wrong' ? '✕' : i + 1}</span></button>
        })}
      </div>
      <div className="center" style={{ minHeight: 48 }} aria-live="polite">{picked !== null && picked !== q.answer && <Btn kind="primary" size="big" onClick={next}>{t('exam.next')}</Btn>}</div>
    </Page>
  )
}
