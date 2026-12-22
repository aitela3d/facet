import { useEffect, useRef } from 'react'
import { useI18n, type Key } from './i18n'
import { isMacApp, native } from './platform'
import { useRoute, type Section } from './router'
import { AlgsScreen } from './screens/Algs'
import { LearnScreen } from './screens/Learn'
import { OtherScreen } from './screens/Other'
import { SettingsScreen } from './screens/Settings'
import { StatsScreen } from './screens/Stats'
import { TimerScreen } from './screens/Timer'
import { TrainScreen } from './screens/Train'
import { store, useStore } from './store'
import { Icon, Page, ToastHost } from './ui/kit'
import { Gem } from './ui/icons'

const MAIN: readonly Section[] = ['timer', 'train', 'algs', 'stats', 'learn', 'settings']
const TABS: readonly Section[] = ['timer', 'train', 'algs', 'stats', 'more']
const navKey = (s: Section): Key => `nav.${s}`
const inMore = (s: Section) => s === 'learn' || s === 'settings' || s === 'other' || s === 'more'

export function App() {
  const { t, lang } = useI18n()
  const route = useRoute()
  const { section, args } = route
  const main = useRef<HTMLElement>(null)
  const saveError = useStore(() => store.saveError)
  const path = `${section}/${args.join('/')}`
  // Tabs inside one screen keep the scroll place; another page starts from the top.
  useEffect(() => { main.current?.scrollTo(0, 0) }, [path])
  useEffect(() => {
    if (!isMacApp) return
    const names = ['about', 'settings', 'hide', 'hideOthers', 'showAll', 'quit', 'file', 'close', 'edit', 'undo', 'redo', 'cut', 'copy', 'paste', 'selectAll', 'view', 'fullScreen', 'window', 'minimize', 'zoom', 'lossTitle', 'lossText', 'lossStay', 'lossQuit'] as const
    const labels: Record<string, string> = Object.fromEntries(names.map((n) => [n, t(`menu.${n}`)]))
    for (const s of ['timer', 'train', 'algs', 'stats', 'learn'] as const) labels[s] = t(`nav.${s}`)
    void native('menu', { labels }).catch(() => {})
  }, [lang])
  const link = (s: Section, current: boolean, cls = 'nav') => <a key={s} href={`#/${s}`} className={cls} aria-current={current ? 'page' : undefined}><Icon name={s} />{t(navKey(s))}</a>
  return (<>
    <div className="top-strip" aria-hidden="true" />
    <div className="app">
      <nav className="side" aria-label={t('nav.label')}>
        <div className="brand"><Gem size={19} />Facet</div>
        {MAIN.map((s) => link(s, s === section))}
        <span className="grow" />
        {link('other', section === 'other', 'nav quiet')}
      </nav>
      <main className="main" ref={main} tabIndex={-1}>
        {saveError && <p className="banner" role="alert">{t('error.save')}</p>}
        {section === 'timer' && <TimerScreen />}
        {section === 'train' && <TrainScreen />}
        {section === 'algs' && <AlgsScreen args={args} />}
        {section === 'stats' && <StatsScreen args={args} />}
        {section === 'learn' && <LearnScreen args={args} />}
        {section === 'settings' && <SettingsScreen />}
        {section === 'other' && <OtherScreen args={args} />}
        {section === 'more' && (
          <Page title={t('nav.more')} narrow>
            <div className="list">{(['learn', 'settings'] as const).map((s) => <a key={s} className="li" href={`#/${s}`}><Icon name={s} /><span className="grow">{t(navKey(s))}</span><Icon name="next" /></a>)}</div>
            <a className="li muted small" href="#/other"><Icon name="other" /><span className="grow">{t('nav.other')}</span></a>
          </Page>
        )}
      </main>
      <nav className="tabs" aria-label={t('nav.label')}>{TABS.map((s) => link(s, s === 'more' ? inMore(section) : s === section, ''))}</nav>
    </div>
    <ToastHost />
  </>)
}
