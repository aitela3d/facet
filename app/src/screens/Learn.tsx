import ruText from '../../../content/lessons.ru.md?raw'
import enText from '../../../content/lessons.en.md?raw'
import { FOUNDATION } from '../data/algs'
import { useI18n } from '../i18n'
import type { Lang } from '../prefs'
import { Markdown, splitLessons, type Lesson } from '../learn/markdown'
import { learnedOf, store, useStore } from '../store'
import { Icon, Page } from '../ui/kit'
import { EXAMS, ExamScreen, bestExam, examReady, type ExamKind } from './Exam'
import './learn.css'

const LESSONS: Record<Lang, Lesson[]> = { ru: splitLessons(ruText), en: splitLessons(enText) }
/** Lessons 6 and 7 belong to the quiet 2×2 and 4×4 section. */
export const lessonOf = (lang: Lang, n: number) => LESSONS[lang].find((x) => x.n === n)
const MAIN = [1, 2, 3, 4, 5]

export function LearnScreen({ args }: { args: string[] }) {
  const { t, lang } = useI18n()
  useStore(() => store.rev)
  if (args[0] === 'exam' && EXAMS.includes(args[1] as ExamKind) && examReady(args[1] as ExamKind)) return <ExamScreen key={args[1]} kind={args[1] as ExamKind} />
  const lesson = MAIN.includes(Number(args[0])) ? lessonOf(lang, Number(args[0])) : undefined
  if (lesson) {
    const next = lessonOf(lang, lesson.n + 1)
    return (
      <Page title={lesson.title} back="#/learn" narrow>
        <Markdown body={lesson.body} />
        <div className="row wrap">
          {lesson.n === 1 && <a className="btn primary big" href="#/learn/exam/moves-basic">{t('learn.toExam')}</a>}
          {lesson.n === 4 && <a className="btn primary big" href="#/algs/F2L">{t('learn.toF2L')}</a>}
          {lesson.n === 5 && <a className="btn primary big" href="#/algs/OLL">{t('learn.toAlgs')}</a>}
          {MAIN.includes(lesson.n + 1) && next && <a className="btn big" href={`#/learn/${next.n}`}>{next.title}<Icon name="next" /></a>}
        </div>
      </Page>
    )
  }
  const steps = ['1', '2', '3', '4', '5', '6', '7'] as const
  return (
    <Page title={t('nav.learn')} narrow>
      <section className="card stack">
        <div className="row between wrap"><h2>{t('learn.route')}</h2><span className="muted num">{t('learn.progress', { n: learnedOf(FOUNDATION), total: FOUNDATION.length })}</span></div>
        <ol className="route">{steps.map((s) => <li key={s}>{t(`route.${s}`)}</li>)}</ol>
      </section>
      <section className="stack"><h2>{t('learn.lessons')}</h2>
        <div className="list">{MAIN.map((n) => { const x = lessonOf(lang, n)!; return <a className="li" key={n} href={`#/learn/${n}`}><span className="muted num">{n}</span><span className="grow">{x.title}</span><Icon name="next" /></a> })}</div>
      </section>
      {(['moves', 'algs'] as const).map((g) => (
        <section className="stack" key={g}><div><h2>{t(`exam.${g}`)}</h2><p className="muted small">{t(`exam.${g}Note`)}</p></div>
          <div className="list">{EXAMS.filter((e) => e.startsWith(g)).map((e) => {
            const top = bestExam(e)
            const body = <><span className="grow">{t(`level.${e}`)}{!examReady(e) && <span className="muted small"> · {t('exam.needKnown')}</span>}</span><span className="muted num small">{top === null ? '' : t('exam.bestShort', { n: top })}</span><Icon name="next" /></>
            return examReady(e) ? <a key={e} className="li" href={`#/learn/exam/${e}`}>{body}</a> : <div key={e} className="li muted">{body}</div>
          })}</div>
        </section>
      ))}
    </Page>
  )
}
