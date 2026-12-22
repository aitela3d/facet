import { useSyncExternalStore } from 'react'
import { registerSW } from 'virtual:pwa-register'
import { t } from './i18n'
import { toast } from './ui/kit'

const HOUR = 3_600_000
let install: (() => void) | null = null
const subs = new Set<() => void>()
/** Not null while a new version is downloaded and waits: the settings offer it for as long as needed. */
export const useUpdate = () => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), () => install)

export function register() {
  if (!('serviceWorker' in navigator)) return
  // A new version waits until the user agrees or closes the app: a solve is never interrupted.
  const update = registerSW({
    onNeedRefresh: () => {
      install = () => void update(true)
      subs.forEach((f) => f())
      toast(t('app.update'), { label: t('app.updateGo'), run: install }, 60)
    },
    onRegisteredSW: (_url, reg) => {
      // An app on the Home Screen can live in memory for weeks without a single real start.
      let checked = Date.now()
      document.addEventListener('visibilitychange', () => {
        if (!reg || document.visibilityState !== 'visible' || Date.now() - checked < HOUR) return
        checked = Date.now()
        void reg.update().catch(() => {})
      })
    },
  })
}
