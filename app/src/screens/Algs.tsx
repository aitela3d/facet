import { useMemo, useState } from 'react'
import { mirror } from '../cube/model'
import { checkUserAlg, type SetName } from '../cube/check'
import { CasePic } from '../cube/pictures'
import { BY_SET, CASE_BY_ID, FOUNDATION, FOUNDATION_F2L, SETS, chanceValue, type AlgCase } from '../data/algs'
import { useI18n, type Key } from '../i18n'
import { go } from '../router'
import { algOf, attemptsOf, learnedOf, setCustomAlg, setStatus, statusOf, store, useStore } from '../store'
import { best, formatCs } from '../store/stats'
import type { Status } from '../store/types'
import { AlgText, Btn, Dialog, Empty, Icon, Menu, Page, Seg, toast } from '../ui/kit'
import { CasePad, CaseStats, attemptCs } from './CaseTimer'
import './algs.css'

export const STATUSES: readonly Status[] = ['new', 'learning', 'known']
export const statusKey = (s: Status): Key => `status.${s}`
const rev = () => store.rev
let filters: { group: string; status: Status | 'all' } = { group: 'all', status: 'all' }

export function AlgsScreen({ args }: { args: string[] }) {
  const c = CASE_BY_ID.get(args[0] ?? '')
  if (c) return <CaseScreen key={c.id} c={c} />
  const set = SETS.find((s) => s === args[0]) ?? 'OLL'
  return <SetScreen key={set} set={set} />
}

function SetScreen({ set }: { set: SetName }) {
  const { t, l } = useI18n()
  useStore(rev)
  const [group, setGroup] = useState(filters.group)
  const [status, setStatusFilter] = useState(filters.status)
  const groups = useMemo(() => [...new Map(BY_SET[set].map((c) => [c.group.en, c.group])).values()], [set])
  const realGroup = groups.some((g) => g.en === group) ? group : 'all'
  filters = { group: realGroup, status }
  const list = BY_SET[set].filter((c) => (realGroup === 'all' || c.group.en === realGroup) && (status === 'all' || statusOf(c.id) === status))
  const tier = (x: AlgCase['tier']) => list.filter((c) => c.tier === x)
  const found = set === 'F2L' ? FOUNDATION_F2L : FOUNDATION
  return (
    <Page title={t('nav.algs')} right={<Seg label={t('algs.set')} value={set} onChange={(s) => go(`algs/${s}`, true)} options={SETS.map((s) => ({ value: s, label: s }))} />}>
      <div className="row filters">
        <select className="field" aria-label={t('algs.group')} value={realGroup} onChange={(e) => setGroup(e.target.value)}>
          <option value="all">{t('algs.allGroups')}</option>
          {groups.map((g) => <option key={g.en} value={g.en}>{l(g)}</option>)}
        </select>
        <select className="field" aria-label={t('algs.status')} value={status} onChange={(e) => setStatusFilter(e.target.value as Status)}>
          <option value="all">{t('algs.allStatuses')}</option>
          {STATUSES.map((s) => <option key={s} value={s}>{t(statusKey(s))}</option>)}
        </select>
      </div>
      {tier('base').length > 0 && (
        <section className="foundation">
          <div className="row between wrap"><h2>{t('algs.foundation')}</h2><span className="muted num">{t('algs.learned', { n: learnedOf(found), total: found.length })}</span></div>
          <p className="muted small">{t(set === 'F2L' ? 'algs.foundationF2L' : set === 'OLL' ? 'algs.foundationOLL' : 'algs.foundationPLL')}</p>
          <Grid cases={tier('base')} />
        </section>
      )}
      {tier('main').length > 0 && <Grid cases={tier('main')} />}
      {tier('rare').length > 0 && <section className="stack rare"><h2>{t('algs.rare')}</h2><Grid cases={tier('rare')} /></section>}
      {!list.length && <Empty action={<Btn onClick={() => { setGroup('all'); setStatusFilter('all') }}>{t('algs.reset')}</Btn>}>{t('algs.nothing')}</Empty>}
    </Page>
  )
}

const Grid = ({ cases }: { cases: AlgCase[] }) => <div className="case-grid">{cases.map((c) => <CaseCard key={c.id} c={c} />)}</div>

export function StatusChip({ s }: { s: Status }) {
  const { t } = useI18n()
  return <span className={`chip ${s === 'known' ? 'good' : s === 'learning' ? 'accent' : ''}`}>{s === 'known' && <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true"><path d="M1.5 5.5l2.5 2.5 4.5-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}{t(statusKey(s))}</span>
}

function CaseCard({ c }: { c: AlgCase }) {
  const { t, l } = useI18n()
  const { blocks } = algOf(c)
  const top = best(attemptsOf(c.id).speed.map(attemptCs))
  return (
    <a className="case-card" href={`#/algs/${c.id}`}>
      <div className="case-pic"><CasePic c={c} /></div>
      <div className="case-body">
        <div className="row between"><h3>{l(c.name)}</h3>{c.tier === 'base' ? <span className="chip accent">{t('algs.base')}</span> : c.tier === 'rare' ? <Chance c={c} short /> : null}</div>
        <AlgText blocks={blocks} variant="plain" />
        <div className="row between case-foot"><StatusChip s={statusOf(c.id)} /><span className="muted num small">{top === null ? '' : formatCs(top)}</span></div>
      </div>
    </a>
  )
}

function Chance({ c, short }: { c: AlgCase; short?: boolean }) {
  const { t, num } = useI18n()
  const p = chanceValue(c.chance) * 100
  const pct = `${num(p, p < 1 ? 2 : 1)}%`
  if (short) return <span className="muted small num">{pct}</span>
  return <span className="muted small">{t(c.set === 'F2L' ? 'case.chanceF2L' : 'case.chance', { n: Math.round(1 / chanceValue(c.chance)), pct })}</span>
}

function CaseScreen({ c }: { c: AlgCase }) {
  const { t, l, num } = useI18n()
  useStore(rev)
  const [left, setLeft] = useState(false)
  const [edit, setEdit] = useState(false)
  const own = algOf(c)
  const list = BY_SET[c.set]
  const next = list[list.indexOf(c) + 1]
  const prev = list[list.indexOf(c) - 1]
  const blocks = left ? own.blocks.map(mirror) : own.blocks
  const menu = [{ label: t('case.replace'), onClick: () => setEdit(true) }]
  if (own.custom) menu.push({ label: t('case.restore'), onClick: () => { setCustomAlg(c.id, null); toast(t('case.restored')) } })
  return (
    <Page title={l(c.name)} back={`#/algs/${c.set}`} right={<Menu label={t('more')} items={menu} />}>
      <div className="case">
        <div className="stack case-left hide-timing">
          <div className="card case-hero">
            <CasePic c={c} left={left} title={l(c.name)} />
            <div className="stack sm center"><span>{l(c.group)}</span><Chance c={c} /></div>
          </div>
          {c.twoLook && (
            <div className="card two-look">
              <div><CasePic c={c} focus title={t('case.focusPic')} /></div>
              <div className="stack sm"><h3>{t(`case.look.${c.twoLook.step}`)}</h3><p className="small muted">{t('case.lookNote', { pct: num(chanceValue(c.twoLook.chance) * 100, 0) })}</p></div>
            </div>
          )}
          <Seg label={t('algs.status')} value={statusOf(c.id)} onChange={(s) => setStatus(c.id, s)} options={STATUSES.map((s) => ({ value: s, label: t(statusKey(s)) }))} />
        </div>
        <div className="stack case-right">
          <div className="card stack hide-timing">
            <div className="row between wrap">
              <h3 className="muted">{own.custom ? t('case.ownAlg') : t('case.alg')}</h3>
              {c.set === 'F2L' && <Seg label={t('case.slot')} value={left ? 'l' : 'r'} onChange={(v) => setLeft(v === 'l')} options={[{ value: 'r', label: t('case.right') }, { value: 'l', label: t('case.left') }]} />}
            </div>
            <AlgText blocks={blocks} variant="lg" />
            {blocks.some((b) => /[xyz]/.test(b)) && <p className="muted small">{t('case.rotations')}</p>}
          </div>
          <CasePad caseId={c.id} mode="speed" />
          <CaseStats caseId={c.id} mode="speed" />
        </div>
      </div>
      <nav className="row between hide-timing" aria-label={t('case.neighbours')}>
        {prev ? <a className="btn plain" href={`#/algs/${prev.id}`}><Icon name="back" />{l(prev.name)}</a> : <span />}
        {next && <a className="btn" href={`#/algs/${next.id}`}>{t('case.next', { name: l(next.name) })}<Icon name="next" /></a>}
      </nav>
      <ReplaceDialog c={c} open={edit} onClose={() => setEdit(false)} />
    </Page>
  )
}

function ReplaceDialog({ c, open, onClose }: { c: AlgCase; open: boolean; onClose: () => void }) {
  const { t } = useI18n()
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const save = () => {
    const alg = text.replace(/[()[\],]/g, ' ').replace(/[’‘`´]/g, "'").trim().replace(/\s+/g, ' ')
    const p = checkUserAlg(c.set, c.facelets, alg)
    if (p) {
      setError(p.kind === 'token' ? t('replace.token', { move: p.token.slice(0, 12) }) : t(`replace.${p.kind}`))
      return
    }
    setCustomAlg(c.id, alg === c.alg ? null : alg)
    toast(t('replace.saved'))
    setText(''); setError(''); onClose()
  }
  return (
    <Dialog open={open} onClose={onClose} title={t('case.replace')} actions={<><Btn kind="plain" onClick={onClose}>{t('cancel')}</Btn><Btn kind="primary" onClick={save}>{t('replace.check')}</Btn></>}>
      <p className="muted">{t('replace.how')}</p>
      <input className="field" autoFocus autoCapitalize="off" autoCorrect="off" spellCheck={false} style={{ fontFamily: 'var(--mono)' }} value={text} placeholder={c.alg} aria-label={t('case.alg')} aria-invalid={!!error}
        onChange={(e) => { setText(e.target.value); setError('') }} onKeyDown={(e) => { if (e.key === 'Enter') save() }} />
      {error && <p role="alert" style={{ color: 'var(--bad)' }}>{error}</p>}
    </Dialog>
  )
}

