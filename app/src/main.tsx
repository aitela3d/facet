import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { t } from './i18n'
import { isMacApp } from './platform'
import { applyLook } from './prefs'
import { store } from './store'
import { NewerDataError } from './store/store'
import { startSync } from './sync'
import { unlock } from './sound'
import { toast } from './ui/kit'
import './ui/styles.css'

applyLook()
const root = createRoot(document.getElementById('root')!)

async function start() {
  try {
    await store.init('facet')
  } catch (e) {
    root.render(<div className="fatal"><div className="stack center"><h1>{t('error.open')}</h1><p className="muted">{t(e instanceof NewerDataError ? 'error.newer' : 'error.openText')}</p><p><button type="button" className="btn primary" onClick={() => location.reload()}>{t('error.retry')}</button></p></div></div>)
    return
  }
  root.render(<StrictMode><App /></StrictMode>)
  if (store.restored.length) toast(t('data.restored'), undefined, 60)
  for (const e of ['pointerdown', 'keydown'] as const) window.addEventListener(e, unlock, { capture: true })
  void startSync()
  if (!isMacApp) {
    // Asks the browser not to throw the data away when space runs low.
    void navigator.storage?.persist?.().catch(() => false)
    if (import.meta.env.PROD) void import('./pwa').then((m) => m.register())
  }
}
void start()
