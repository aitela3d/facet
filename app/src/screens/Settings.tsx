import { useEffect, useRef, useState, type ReactNode } from 'react'
import { version } from '../../package.json'
import { exportCsv, exportJson, parseImport, saveFile } from '../data/transfer'
import { useI18n } from '../i18n'
import { ACCENTS, HOLDS, SOUND_SETS, getPrefs, setPrefs, usePrefs } from '../prefs'
import { useUpdate } from '../pwa'
import { hush, play, unlock } from '../sound'
import { setShared, shared, solves, store, useStore } from '../store'
import { retryKey, sync, syncNow, useSync } from '../sync'
import { Btn, Dialog, Page, Seg, Switch, toast } from '../ui/kit'
import { Gem, Icon } from '../ui/icons'
import { GoalField } from './Stats'
import './settings.css'

const NEW_KEY = 'https://github.com/settings/personal-access-tokens/new'

const Row = ({ label, note, children }: { label: string; note?: string; children: ReactNode }) => (
  <div className="li set-row"><div className="grow"><div>{label}</div>{note && <div className="muted small">{note}</div>}</div>{children}</div>
)
const Group = ({ title, children }: { title: string; children: ReactNode }) => <section className="stack sm"><h2>{title}</h2><div className="list">{children}</div></section>

export function SettingsScreen() {
  const { t, num } = useI18n()
  const p = usePrefs()
  const s = useStore(shared)
  return (
    <Page title={t('nav.settings')} narrow>
      <Group title={t('set.look')}>
        <Row label={t('set.lang')}><Seg label={t('set.lang')} value={p.lang} onChange={(lang) => setPrefs({ lang })} options={[{ value: 'ru', label: 'Русский' }, { value: 'en', label: 'English' }]} /></Row>
        <Row label={t('set.theme')}><Seg label={t('set.theme')} value={p.theme} onChange={(theme) => setPrefs({ theme })} options={(['system', 'light', 'dark'] as const).map((v) => ({ value: v, label: t(`theme.${v}`) }))} /></Row>
        <Row label={t('set.accent')} note={t(`accent.${p.accent}`)}>
          <div className="gems" role="radiogroup" aria-label={t('set.accent')}>{ACCENTS.map((a) => (
            <button key={a} type="button" role="radio" aria-checked={a === p.accent} aria-label={t(`accent.${a}`)} title={t(`accent.${a}`)} data-gem={a} onClick={() => { play('toggle'); setPrefs({ accent: a }) }}><Gem size={26} colour="var(--gem)" /></button>
          ))}</div>
        </Row>
      </Group>

      <Group title={t('set.timer')}>
        <Row label={t('timer.inspection')} note={t('set.inspectionNote')}><Switch label={t('timer.inspection')} value={p.inspection} onChange={(inspection) => setPrefs({ inspection })} /></Row>
        <Row label={t('set.hold')} note={t('set.holdNote')}><Seg label={t('set.hold')} value={p.hold} onChange={(hold) => setPrefs({ hold })} options={HOLDS.map((h) => ({ value: h, label: h ? `${num(h / 1000, h % 100 ? 2 : 1)} ${t('sec')}` : t('set.holdNone') }))} /></Row>
        <Row label={t('set.hide')} note={t('set.hideNote')}><Switch label={t('set.hide')} value={p.hideTime} onChange={(hideTime) => setPrefs({ hideTime })} /></Row>
        <Row label={t('timer.stages')} note={t('set.stagesNote')}><Switch label={t('timer.stages')} value={p.stages} onChange={(stages) => setPrefs({ stages })} /></Row>
        <Row label={t('set.goal')} note={t('set.goalNote')}><GoalField goal={s.goal} /></Row>
      </Group>

      <Group title={t('set.sound')}>
        <Row label={t('set.soundOn')} note={t('set.soundOnNote')}><Switch label={t('set.soundOn')} value={p.sound} onChange={(sound) => { setPrefs({ sound }); if (sound) { unlock(); play('toggle') } else hush() }} /></Row>
        {p.sound && <>
          <Row label={t('set.volume')}><input type="range" min="0" max="1" step="0.05" value={p.volume} aria-label={t('set.volume')} onChange={(e) => setPrefs({ volume: Number(e.target.value) })} onPointerUp={() => play('stop')} onKeyUp={() => play('stop')} /></Row>
          <div role="radiogroup" aria-label={t('set.soundSet')}>{SOUND_SETS.map((x) => (
            <div className="li sound" key={x}>
              <button type="button" role="radio" aria-checked={p.soundSet === x} className="grow row" onClick={() => { setPrefs({ soundSet: x }); play('stop') }}><span className="radio" /><span className="stack sm" style={{ gap: 0 }}><span>{t(`sound.${x}`)}</span><span className="muted small">{t(`sound.${x}Note`)}</span></span></button>
              <Btn size="sm" icon="play" aria-label={t('set.listen', { name: t(`sound.${x}`) })} onClick={() => demo(x)} />
            </div>
          ))}</div>
        </>}
      </Group>

      <Group title={t('set.training')}><Row label={t('set.srs')} note={t('set.srsNote')}><Switch label={t('set.srs')} value={s.srs} onChange={(v) => setShared('srs', v)} /></Row></Group>
      <SyncGroup />
      <DataGroup />
      <Version />
    </Page>
  )
}

function Version() {
  const { t } = useI18n()
  const install = useUpdate()
  return (
    <div className="stack sm center">
      {install && <div><Btn kind="primary" onClick={install}>{t('app.updateGo')}</Btn></div>}
      <p className="muted small">Facet {version}{install && ` · ${t('app.update').toLowerCase()}`}</p>
    </div>
  )
}

function demo(set: (typeof SOUND_SETS)[number]) {
  ;(['toggle', 'ready', 'stop', 'record'] as const).forEach((e, i) => setTimeout(() => play(e, set), 200 + i * 480))
}

export function ago(ms: number, t: ReturnType<typeof useI18n>['t']): string {
  const m = Math.floor(ms / 60_000)
  if (m < 1) return t('sync.now')
  if (m < 60) return t('sync.min', { n: m })
  const h = Math.floor(m / 60)
  return h < 24 ? t('sync.hours', { n: h }) : t('sync.days', { n: Math.floor(h / 24) })
}

function SyncGroup() {
  const { t } = useI18n()
  const st = useSync()
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [, tick] = useState(0)
  useEffect(() => { const i = setInterval(() => tick((n) => n + 1), 30_000); return () => clearInterval(i) }, [])
  const on = st.state !== 'off'
  const locked = st.error === 'keychain'
  const dead = st.error === 'token' || locked
  const connect = async () => {
    setBusy(true)
    setError(null)
    const code = await sync.connect(key)
    if (code) setError(t(code === 'offline' || code === 'limit' || code === 'server' || code === 'keychain' ? `keyErr.${code}` : `syncErr.${code}`))
    else { setKey(''); toast(t('sync.connected')); void syncNow() }
    setBusy(false)
  }
  return (
    <Group title={t('set.sync')}>
      {on && (
        <div className="li set-row">
          <div className="grow"><div>{st.state === 'busy' ? t('sync.busy') : st.lastSync ? t('sync.last', { when: ago(Date.now() - st.lastSync, t) }) : t('sync.never')}</div>
            {st.error && <div className="small" role="alert" style={{ color: 'var(--bad)' }}>{t(`syncErr.${st.error}`)}</div>}</div>
          {locked && <Btn icon="sync" onClick={() => void retryKey()}>{t('sync.retry')}</Btn>}
          {!dead && <Btn icon="sync" disabled={st.state === 'busy'} onClick={() => void syncNow()}>{t('sync.go')}</Btn>}
        </div>
      )}
      {(!on || dead) && (
        <div className="li stack sync-form">
          <p>{t(locked ? 'sync.sameKey' : dead ? 'sync.newKey' : 'sync.about')}</p>
          <form className="row" onSubmit={(e) => { e.preventDefault(); if (key.trim() && !busy) void connect() }}>
            <input className="field" type="password" autoComplete="off" autoCapitalize="off" autoCorrect="off" spellCheck={false} value={key} onChange={(e) => { setKey(e.target.value); setError(null) }} placeholder={t('sync.key')} aria-label={t('sync.key')} />
            <button className="btn primary" type="submit" disabled={!key.trim() || busy}>{t(busy ? 'sync.checking' : 'sync.connect')}</button>
          </form>
          {error && <p role="alert" style={{ color: 'var(--bad)' }}>{error}</p>}
          <a href={NEW_KEY} target="_blank" rel="noreferrer" className="small">{t('sync.create')}</a>
        </div>
      )}
      {on && <button type="button" className="li muted" onClick={() => { void sync.disconnect(); toast(t('sync.off')) }}>{t('sync.disconnect')}</button>}
    </Group>
  )
}

function DataGroup() {
  const { t } = useI18n()
  const on = useSync().state !== 'off'
  const [ask, setAsk] = useState<'clear' | 'wipe' | null>(null)
  const [word, setWord] = useState('')
  const file = useRef<HTMLInputElement>(null)
  const day = () => new Date().toLocaleDateString('sv')
  const save = async (name: string, text: string, type: string) => {
    try { if (await saveFile(name, text, type)) toast(t('data.saved')) } catch { toast(t('data.failed')) }
  }
  const load = async (f: File | undefined) => {
    if (!f) return
    const r = parseImport(await f.text())
    if (!r.ok) { toast(t(r.reason === 'newer' ? 'data.newer' : 'data.notOurs')); return }
    try { await store.backend.backup('before-import') } catch { toast(t('data.failed')); return }
    const n = store.merge(r.records, { own: true })
    setPrefs(r.prefs)
    toast(t('data.imported', { n }))
  }
  const open = (what: 'clear' | 'wipe') => { setWord(''); setAsk(what) }
  const close = () => setAsk(null)
  const go = async () => {
    close()
    if (ask === 'wipe') { await sync.disconnect(); await store.wipe(); toast(t('data.wiped')); return }
    try { await store.clear() } catch { toast(t('data.failed')); return }
    toast(t('data.cleared'))
    // The other devices should learn about it as soon as possible.
    void syncNow()
  }
  return (
    <Group title={t('set.data')}>
      <button type="button" className="li" onClick={() => void save(`facet-${day()}.json`, exportJson(store.everything(), getPrefs()), 'application/json')}><span className="grow">{t('data.json')}<span className="muted small block">{t('data.jsonNote')}</span></span><Icon name="next" /></button>
      <button type="button" className="li" onClick={() => void save(`facet-${day()}.csv`, exportCsv(solves()), 'text/csv')}><span className="grow">{t('data.csv')}<span className="muted small block">{t('data.csvNote')}</span></span><Icon name="next" /></button>
      <button type="button" className="li" onClick={() => file.current?.click()}><span className="grow">{t('data.import')}<span className="muted small block">{t('data.importNote')}</span></span><Icon name="next" /></button>
      <button type="button" className="li" disabled={!on} onClick={() => open('clear')}><span className="grow"><span style={{ color: on ? 'var(--bad)' : 'var(--muted)' }}>{t('data.clear')}</span><span className="muted small block">{t(on ? 'data.clearNote' : 'data.clearOff')}</span></span></button>
      <button type="button" className="li" onClick={() => open('wipe')}><span className="grow"><span style={{ color: 'var(--bad)' }}>{t('data.wipe')}</span><span className="muted small block">{t('data.wipeNote')}</span></span></button>
      <Dialog open={!!ask} onClose={close} title={t(`data.${ask ?? 'wipe'}Title`)} actions={<>
        <Btn kind="plain" onClick={close}>{t('cancel')}</Btn>
        <Btn kind="danger" disabled={word.trim().toLowerCase() !== t(`data.${ask ?? 'wipe'}Word`)} onClick={() => void go()}>{t(ask === 'clear' ? 'data.clearGo' : 'data.wipe')}</Btn>
      </>}>
        <p>{t(`data.${ask ?? 'wipe'}Text`)}</p>
        <label className="stack sm"><span className="muted">{t('data.type', { word: t(`data.${ask ?? 'wipe'}Word`) })}</span><input className="field" autoFocus autoCapitalize="off" value={word} onChange={(e) => setWord(e.target.value)} /></label>
      </Dialog>
      <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => { void load(e.target.files?.[0]); e.target.value = '' }} />
    </Group>
  )
}
