import { useCallback, useEffect, useState } from 'react'
import { allRotations, apply, invert, solved } from '../cube/model'
import { CubeNet, StatePic, StateTopPic } from '../cube/pictures'
import { randomScramble } from '../cube/scramble'
import { EXTRA, type ExtraAlg } from '../data/algs'
import { useI18n } from '../i18n'
import { Markdown } from '../learn/markdown'
import { go } from '../router'
import { AlgText, Btn, Page, Seg } from '../ui/kit'
import { lessonOf } from './Learn'
import './learn.css'

const PUZZLES = { '2x2': { n: 2, event: '222', lesson: 6 }, '4x4': { n: 4, event: '444', lesson: 7 } } as const
type Puzzle = keyof typeof PUZZLES

/** The cube before the formula, held so that it looks as close to solved as possible. */
export function stateBefore(e: ExtraAlg): string {
  const n = PUZZLES[e.puzzle].n
  const target = solved(n)
  const diff = (s: string) => { let d = 0; for (let i = 0; i < s.length; i++) if (s[i] !== target[i]) d++; return d }
  return allRotations(apply(target, invert(e.alg), n), n).reduce((a, b) => (diff(b) < diff(a) ? b : a))
}

export function OtherScreen({ args }: { args: string[] }) {
  const { t, l, lang } = useI18n()
  const puzzle: Puzzle = args[0] === '4x4' ? '4x4' : '2x2'
  const { n, lesson } = PUZZLES[puzzle]
  const text = lessonOf(lang, lesson)
  return (
    <Page title={t('nav.other')} narrow right={<Seg label={t('nav.other')} value={puzzle} onChange={(p) => go(`other/${p}`, true)} options={[{ value: '2x2', label: '2×2' }, { value: '4x4', label: '4×4' }]} />}>
      {text && <Markdown body={text.body} />}
      <section className="stack"><h2>{t('other.algs')}</h2>
        {EXTRA.filter((e) => e.puzzle === puzzle).map((e) => (
          <div className="card extra" key={e.id}>
            {e.id.includes('parity') || n === 2 ? <StateTopPic state={stateBefore(e)} n={n} title={l(e.name)} /> : <StatePic state={stateBefore(e)} n={n} title={l(e.name)} />}
            <div className="stack sm"><h3>{l(e.name)}</h3><p className="muted small">{l(e.when)}</p><AlgText blocks={e.blocks} /></div>
          </div>
        ))}
      </section>
      <Scrambler key={puzzle} puzzle={puzzle} />
    </Page>
  )
}

function Scrambler({ puzzle }: { puzzle: Puzzle }) {
  const { t } = useI18n()
  const { n, event } = PUZZLES[puzzle]
  const [text, setText] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const make = useCallback(() => {
    setBusy(true)
    randomScramble(event).then(setText, () => setText('')).finally(() => setBusy(false))
  }, [event])
  useEffect(make, [make])
  return (
    <section className="stack"><h2>{t('timer.scramble')}</h2>
      <div className="card stack">
        <p style={{ font: '550 17px/1.6 var(--mono)', wordSpacing: '.2em', minHeight: '1.6em' }} translate="no">{text === null ? t('timer.mixing') : text || t('train.failed')}</p>
        {text && <div className="big-net"><CubeNet state={apply(solved(n), text, n)} n={n} title={t('timer.net')} /></div>}
        <div><Btn icon="refresh" disabled={busy} onClick={make}>{t('timer.new')}</Btn></div>
      </div>
    </section>
  )
}
