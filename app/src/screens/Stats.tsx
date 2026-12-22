import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CasePic, CubeNet } from '../cube/pictures'
import { apply, solved } from '../cube/model'
import { CASES } from '../data/algs'
import { useI18n } from '../i18n'
import { go } from '../router'
import { attempts, setShared, shared, statusOf, store, useSolves, useStore } from '../store'
import { AVERAGES, DNF, best, currentAverage, formatCs, formatSolve, mean, recordIndexes, rollingAverage, summarize, toCs } from '../store/stats'
import type { Mode, Rec } from '../store/types'
import { AlgText, Btn, Dialog, Empty, Icon, Page, Seg } from '../ui/kit'
import { Bars, TimeChart, type Bar } from '../ui/charts'
import { attemptCs } from './CaseTimer'
import { SolveTools, Stat, StageBar } from './Timer'
import { StatusChip } from './Algs'
import './stats.css'

type Period = 'day' | 'week' | 'month' | 'all'
const PERIODS: readonly Period[] = ['day', 'week', 'month', 'all']
const TABS = ['overview', 'algs', 'history'] as const
type Tab = (typeof TABS)[number]
const DAY = 86_400_000
const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0)
/** Calendar days back, safe when the clocks change. */
const daysBack = (n: number) => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - n); return d.getTime() }
const since = (p: Period) => (p === 'day' ? daysBack(0) : p === 'week' ? daysBack(6) : p === 'month' ? daysBack(29) : -Infinity)
let kept: Period = 'all'

export function StatsScreen({ args }: { args: string[] }) {
  const { t } = useI18n()
  const tab: Tab = TABS.find((x) => x === args[0]) ?? 'overview'
  return (
    <Page title={t('nav.stats')} right={<Seg label={t('nav.stats')} value={tab} onChange={(v) => go(`stats/${v}`, true)} options={TABS.map((v) => ({ value: v, label: t(`stats.${v}`) }))} />}>
      {tab === 'overview' ? <Overview /> : tab === 'algs' ? <AlgTable /> : <History />}
    </Page>
  )
}

function Overview() {
  const { t, lang, num } = useI18n()
  const all = useSolves()
  const { goal } = useStore(shared)
  const [period, setPeriod] = useState<Period>(kept)
  kept = period
  const list = useMemo(() => { const from = since(period); return from === -Infinity ? all : all.filter((r) => r.payload.at >= from) }, [all, period])
  const cs = useMemo(() => list.map((r) => toCs(r.payload)), [list])
  const s = useMemo(() => summarize(cs), [cs])
  const ao12 = useMemo(() => rollingAverage(cs, 12), [cs])
  const recs = useMemo(() => recordIndexes(cs).slice(-40), [cs])
  const hist = useMemo((): Bar[] => {
    const ok = cs.filter((c) => c !== DNF)
    if (!ok.length) return []
    const lo = Math.floor(ok.reduce((a, b) => Math.min(a, b)) / 100)
    const hi = Math.floor(ok.reduce((a, b) => Math.max(a, b)) / 100)
    const w = [1, 2, 5, 10, 30, 60, 300].find((x) => (hi - lo) / x <= 45) ?? Math.ceil((hi - lo) / 45)
    const start = Math.floor(lo / w) * w
    const bins = new Array<number>(Math.floor((hi - start) / w) + 1).fill(0)
    for (const c of ok) bins[Math.floor((c / 100 - start) / w)]!++
    return bins.map((value, i) => { const a = start + i * w; return { key: String(a), value, label: String(a), tip: <><b>{t('stats.solves', { n: value })}</b><br />{a}–{a + w} {t('sec')}</> } })
  }, [cs, t])
  const days = useMemo((): Bar[] => {
    if (!list.length || period === 'day') return []
    const first = period === 'all' ? midnight(list[0]!.payload.at) : since(period)
    const months = (Date.now() - first) / DAY > 92
    const key = (at: number) => { const d = new Date(at); return months ? d.getFullYear() * 12 + d.getMonth() : new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() }
    const count = new Map<number, number>()
    for (const r of list) { const k = key(r.payload.at); count.set(k, (count.get(k) ?? 0) + 1) }
    const out: Bar[] = []
    const add = (k: number, d: Date) => {
      const value = count.get(k) ?? 0
      out.push({ key: String(k), value, label: d.toLocaleDateString(lang, months ? { month: 'short' } : { day: 'numeric', month: 'numeric' }), tip: <><b>{t('stats.solves', { n: value })}</b><br />{d.toLocaleDateString(lang, months ? { month: 'long', year: 'numeric' } : { day: 'numeric', month: 'long' })}</> })
    }
    if (months) for (let k = key(first); k <= key(Date.now()); k++) add(k, new Date(Math.floor(k / 12), k % 12, 1))
    else for (const d = new Date(first); d.getTime() <= Date.now(); d.setDate(d.getDate() + 1)) add(midnight(d.getTime()), new Date(d))
    return out.slice(-60)
  }, [list, period, lang, t])
  const stage = useMemo(() => {
    const xs = list.filter((r) => r.payload.splits && r.payload.penalty !== 'DNF').map((r) => r.payload.splits!)
    return xs.length ? { n: xs.length, avg: [0, 1, 2, 3].map((i) => xs.reduce((a, x) => a + x[i]!, 0) / xs.length) } : null
  }, [list])

  if (!all.length) return <Empty action={<a className="btn primary" href="#/timer">{t('stats.toTimer')}</a>}>{t('stats.empty')}</Empty>
  const tip = (i: number) => {
    const r = list[i]!
    return <><b>{formatSolve(r.payload)}</b>{ao12[i] !== null && <> · ao12 {formatCs(ao12[i])}</>}<br />{new Date(r.payload.at).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' })}</>
  }
  return (
    <>
      <div className="row between wrap">
        <Seg label={t('stats.period')} value={period} onChange={setPeriod} options={PERIODS.map((p) => ({ value: p, label: t(`period.${p}`) }))} />
        <span className="muted num">{t('stats.total', { n: all.length })}</span>
      </div>
      {!list.length ? <Empty>{t('stats.emptyPeriod')}</Empty> : (
        <>
          <dl className="card figures">
            <Stat label={t('stat.best')} value={formatCs(s.best)} />
            <Stat label={t('stat.mean')} value={formatCs(s.mean)} />
            <Stat label={t('stat.count')} value={String(s.count)} />
            <Stat label={t('stat.sd')} value={s.sd === null ? '—' : `±${formatCs(s.sd)}`} />
            <Stat label={t('stat.dnf')} value={`${num((s.dnf / s.count) * 100, 0)}%`} />
            {AVERAGES.map((n) => <Stat key={n} label={`ao${n}`} value={formatCs(s.avg[n]!.now)} note={t('stat.bestShort', { time: formatCs(s.avg[n]!.best) })} />)}
          </dl>
          <section className="card stack">
            <div className="row between wrap"><h2>{t('stats.trend')}</h2><GoalField goal={goal} /></div>
            <TimeChart points={cs} avg={ao12} records={recs} goal={goal * 100} tip={tip} label={t('stats.trend')} height={280} />
            <div className="legend"><span><i className="dot" />{t('stats.lSolve')}</span><span><i />ao12</span><span><i className="mark" />{t('stats.lRecord')}</span><span><i className="goal" />{t('stats.goalLine', { n: num(goal, goal % 1 ? 1 : 0) })}</span></div>
          </section>
          <div className="two">
            <section className="card stack"><h2>{t('stats.hist')}</h2>{hist.length ? <Bars bars={hist} label={t('stats.hist')} /> : <p className="muted">{t('stats.onlyDnf')}</p>}</section>
            {days.length > 0 && <section className="card stack"><h2>{t('stats.days')}</h2><Bars bars={days} label={t('stats.days')} /></section>}
          </div>
          <section className="card stack stage-card">
            <h2>{t('stats.stages')}</h2>
            {stage ? <><StageBar splits={stage.avg} /><p className="muted small center">{t('stats.stagesFrom', { n: stage.n })}</p></> : <p className="muted">{t('stats.noStages')}</p>}
          </section>
        </>
      )}
    </>
  )
}

export function GoalField({ goal }: { goal: number }) {
  const { t } = useI18n()
  const [text, setText] = useState(String(goal))
  useEffect(() => setText(String(goal)), [goal])
  const save = () => {
    const n = Math.round(parseFloat(text.replace(',', '.')) * 10) / 10
    if (n >= 3 && n <= 600) { if (n !== goal) setShared('goal', n) } else setText(String(goal))
  }
  return <label className="row small"><span className="muted">{t('stats.goal')}</span><input className="field goal-field num" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }} /></label>
}

/* ---------- Formulas ---------- */

type Col = 'name' | 'best' | 'mean' | 'ao5' | 'count'
const COLS: readonly Col[] = ['name', 'best', 'mean', 'ao5', 'count']

function AlgTable() {
  const { t, l } = useI18n()
  const by = useStore(attempts)
  const [mode, setMode] = useState<Mode>('speed')
  const [sort, setSort] = useState<{ col: Col; up: boolean }>({ col: 'name', up: true })
  const rows = useMemo(() => CASES.map((c, i) => {
    const list = by.get(c.id)?.[mode] ?? []
    const cs = list.map(attemptCs)
    const rated = list.filter((r) => r.payload.rating)
    return { c, i: ['F2L', 'OLL', 'PLL'].indexOf(c.set) * 1000 + i, best: best(cs), mean: mean(cs), ao5: currentAverage(cs, 5), count: cs.length, miss: rated.length ? rated.reduce((a, r) => a + 3 - r.payload.rating!, 0) / rated.length : null }
  }), [by, mode])
  const sorted = useMemo(() => {
    const k = sort.up ? 1 : -1
    return [...rows].sort((a, b) => {
      if (sort.col === 'name') return (a.i - b.i) * k
      const [x, y] = [a[sort.col], b[sort.col]]
      // Rows without data stay at the bottom in any direction.
      if (!x || !y) return (x ? 0 : 1) - (y ? 0 : 1) || a.i - b.i
      return (x - y) * k || a.i - b.i
    })
  }, [rows, sort])
  const slow = rows.filter((r) => r.mean !== null).sort((a, b) => b.mean! - a.mean!).slice(0, 5)
  const worst = useMemo(() => CASES.flatMap((c) => {
    const rated = (by.get(c.id)?.recog ?? []).filter((r) => r.payload.rating)
    const easy = rated.filter((r) => r.payload.rating === 3).length
    return easy < rated.length ? [{ c, easy, all: rated.length, share: easy / rated.length, mean: mean(rated.map(attemptCs))! }] : []
  }).sort((a, b) => a.share - b.share || b.mean - a.mean).slice(0, 5), [by])
  const fast = rows.some((r) => r.count)
  return (
    <>
      <div className="two">
        <section className="card stack"><h2>{t('stats.slowest')}</h2>
          {slow.length ? <Tops items={slow.map((r) => ({ c: r.c, value: formatCs(r.mean) }))} /> : <p className="muted">{t(mode === 'speed' ? 'stats.noSpeed' : 'stats.noRecog')}</p>}</section>
        <section className="card stack"><h2>{t('stats.worst')}</h2>
          {worst.length ? <Tops items={worst.map((r) => ({ c: r.c, value: t('stats.easy', { a: r.easy, b: r.all }) }))} /> : <p className="muted">{t('stats.noRecog')}</p>}</section>
      </div>
      <div className="row between wrap"><Seg label={t('train.mode')} value={mode} onChange={setMode} options={[{ value: 'speed', label: t('train.speed') }, { value: 'recog', label: t('train.recog') }]} />{!fast && <a href="#/train">{t('stats.toTrain')}</a>}</div>
      <div className="card pad0 table-wrap">
        <table className="table">
          <thead><tr>{COLS.map((c) => (
            <th key={c} aria-sort={sort.col === c ? (sort.up ? 'ascending' : 'descending') : 'none'}>
              <button type="button" onClick={() => setSort({ col: c, up: sort.col === c ? !sort.up : true })}>{c === 'ao5' ? 'ao5' : t(`col.${c}`)}<span aria-hidden="true">{sort.col === c ? (sort.up ? ' ↑' : ' ↓') : ''}</span></button>
            </th>))}</tr></thead>
          <tbody>{sorted.map((r) => (
            <tr key={r.c.id} onClick={() => go(`algs/${r.c.id}`)}>
              <td><a href={`#/algs/${r.c.id}`} className="row"><span className="table-pic"><CasePic c={r.c} /></span><span>{r.c.set === 'PLL' ? `PLL ${l(r.c.name)}` : l(r.c.name)}</span><span className="only-wide"><StatusChip s={statusOf(r.c.id)} /></span></a></td>
              <td className="num">{formatCs(r.best)}</td><td className="num">{formatCs(r.mean)}</td><td className="num">{formatCs(r.ao5)}</td><td className="num">{r.count || '—'}</td>
            </tr>))}</tbody>
        </table>
      </div>
    </>
  )
}

function Tops({ items }: { items: { c: (typeof CASES)[number]; value: string }[] }) {
  const { l } = useI18n()
  return <ul className="tops">{items.map(({ c, value }) => <li key={c.id}><a href={`#/algs/${c.id}`}><span className="table-pic"><CasePic c={c} /></span><span className="grow">{c.set === 'PLL' ? `PLL ${l(c.name)}` : l(c.name)}</span><b className="num">{value}</b></a></li>)}</ul>
}

/* ---------- History: only the visible rows exist on the page ---------- */

const ROW = 56
function History() {
  const { t, lang } = useI18n()
  const all = useSolves()
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<string | null>(null)
  const dayText = useCallback((at: number) => new Date(at).toLocaleDateString(lang, { day: 'numeric', month: 'long', year: 'numeric' }), [lang])
  const list = useMemo(() => {
    const words = q.trim().toLowerCase()
    const back = [...all].reverse()
    if (!words) return back
    return back.filter((r) => `${formatSolve(r.payload)}\n${r.payload.note ?? ''}\n${r.payload.scramble}\n${dayText(r.payload.at)}`.toLowerCase().includes(words))
  }, [all, q, dayText])
  const box = useRef<HTMLDivElement>(null)
  const [range, setRange] = useState<[number, number]>([0, 30])
  useEffect(() => {
    const main = box.current?.closest('.main')
    if (!main) return
    const f = () => {
      const top = box.current!.getBoundingClientRect().top - main.getBoundingClientRect().top
      const a = Math.max(0, Math.floor(-top / ROW) - 8)
      setRange((r) => (r[0] === a ? r : [a, a + Math.ceil(main.clientHeight / ROW) + 16]))
    }
    f()
    main.addEventListener('scroll', f, { passive: true })
    window.addEventListener('resize', f)
    return () => { main.removeEventListener('scroll', f); window.removeEventListener('resize', f) }
  }, [list.length])
  const pick = useCallback(() => (open ? store.get<'solve'>(open) : undefined), [open])
  const cur = useStore(pick)
  if (!all.length) return <Empty action={<a className="btn primary" href="#/timer">{t('stats.toTimer')}</a>}>{t('stats.empty')}</Empty>
  return (
    <>
      <div className="search"><Icon name="search" /><input className="field" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t('stats.search')} aria-label={t('stats.search')} /></div>
      {!list.length ? <Empty>{t('stats.notFound')}</Empty> : (
        <div className="list" ref={box} style={{ height: list.length * ROW + 2, position: 'relative' }}>
          {list.slice(range[0], range[1]).map((r, k) => (
            <button key={r.id} type="button" className="li hist" style={{ position: 'absolute', top: (range[0] + k) * ROW, height: ROW }} onClick={() => setOpen(r.id)}>
              <b className="num">{formatSolve(r.payload)}</b><span className="grow muted small clip">{r.payload.note || r.payload.scramble}</span><span className="muted small nowrap">{dayText(r.payload.at)}</span>
            </button>
          ))}
        </div>
      )}
      <Dialog open={!!cur && !cur.deleted} onClose={() => setOpen(null)} title={cur ? formatSolve(cur.payload) : ''} actions={<Btn kind="primary" onClick={() => setOpen(null)}>{t('close')}</Btn>}>
        {cur && <SolveDetails r={cur} />}
      </Dialog>
    </>
  )
}

function SolveDetails({ r }: { r: Rec<'solve'> }) {
  const { lang } = useI18n()
  const net = useMemo(() => { try { return r.payload.scramble ? apply(solved(), r.payload.scramble) : null } catch { return null } }, [r.payload.scramble])
  return (
    <>
      <p className="muted">{new Date(r.payload.at).toLocaleString(lang, { dateStyle: 'long', timeStyle: 'short' })}</p>
      {r.payload.scramble && <AlgText blocks={r.payload.scramble.split(' ')} variant="plain" />}
      {net && <div style={{ width: 150 }}><CubeNet state={net} /></div>}
      <SolveTools rec={r} />
      {r.payload.splits && <StageBar splits={r.payload.splits} />}
    </>
  )
}
