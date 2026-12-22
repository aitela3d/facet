import { registerSW } from 'virtual:pwa-register'
import { t } from './i18n'
import { toast } from './ui/kit'

export function register() {
  if (!('serviceWorker' in navigator)) return
  // A new version waits until the user agrees or closes the app: a solve is never interrupted.
  const update = registerSW({ onNeedRefresh: () => toast(t('app.update'), { label: t('app.updateGo'), run: () => void update(true) }, 60) })
}
