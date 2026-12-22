import { useSyncExternalStore } from 'react'

export const SECTIONS = ['timer', 'train', 'algs', 'stats', 'learn', 'settings', 'other', 'more'] as const
export type Section = (typeof SECTIONS)[number]
export interface Route { section: Section; args: string[] }

export function parseHash(hash: string): Route {
  const [s = '', ...args] = hash.replace(/^#\/?/, '').split('/').map((x) => { try { return decodeURIComponent(x) } catch { return '' } })
  return { section: SECTIONS.includes(s as Section) ? (s as Section) : 'timer', args: args.filter(Boolean) }
}
export const go = (path: string, replace = false) => {
  if (replace) location.replace(`#/${path}`)
  else location.hash = `#/${path}`
}
const sub = (f: () => void) => { window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f) }
export function useRoute(): Route { return parseHash(useSyncExternalStore(sub, () => location.hash)) }
