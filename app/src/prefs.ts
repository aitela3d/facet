import { useSyncExternalStore } from 'react'
import { isMacApp, native } from './platform'

export type Lang = 'ru' | 'en'
export type Theme = 'system' | 'light' | 'dark'
export const ACCENTS = ['ruby', 'sapphire', 'malachite', 'tourmaline', 'amethyst'] as const
export type Accent = (typeof ACCENTS)[number]
export const SOUND_SETS = ['stone', 'wood', 'drop'] as const
export type SoundSet = (typeof SOUND_SETS)[number]
export const HOLDS = [0, 300, 550] as const

/** Look, sound and timer options belong to a device and are not synced. */
export interface Prefs {
  lang: Lang
  theme: Theme
  accent: Accent
  sound: boolean
  soundSet: SoundSet
  volume: number
  inspection: boolean
  hold: number
  hideTime: boolean
  stages: boolean
  stageGoal: 20 | 30
}
export const DEFAULT_PREFS: Prefs = {
  lang: 'ru', theme: 'system', accent: 'ruby', sound: true, soundSet: 'stone', volume: 0.7,
  inspection: true, hold: 300, hideTime: false, stages: false, stageGoal: 30,
}

export function cleanPrefs(x: unknown): Prefs {
  const p = { ...DEFAULT_PREFS }
  if (!x || typeof x !== 'object') return p
  const o = x as Record<string, unknown>
  if (o.lang === 'en') p.lang = 'en'
  if (o.theme === 'light' || o.theme === 'dark') p.theme = o.theme
  if (ACCENTS.includes(o.accent as Accent)) p.accent = o.accent as Accent
  if (SOUND_SETS.includes(o.soundSet as SoundSet)) p.soundSet = o.soundSet as SoundSet
  if (typeof o.volume === 'number' && o.volume >= 0 && o.volume <= 1) p.volume = o.volume
  if ((HOLDS as readonly unknown[]).includes(o.hold)) p.hold = o.hold as number
  if (o.stageGoal === 20) p.stageGoal = 20
  for (const k of ['sound', 'inspection', 'hideTime', 'stages'] as const) if (typeof o[k] === 'boolean') p[k] = o[k]
  return p
}

function read(): unknown {
  if (typeof window === 'undefined') return null
  if (isMacApp) return window.__facetPrefs
  try { return JSON.parse(localStorage.getItem('facet.prefs') ?? 'null') } catch { return null }
}

let prefs = cleanPrefs(read())
const subs = new Set<() => void>()

export const getPrefs = (): Prefs => prefs

export function setPrefs(patch: Partial<Prefs>): void {
  prefs = cleanPrefs({ ...prefs, ...patch })
  const text = JSON.stringify(prefs)
  if (isMacApp) void native('write', { files: [['prefs.json', text]] }).catch(() => {})
  else try { localStorage.setItem('facet.prefs', text) } catch { /* private mode: keep for this visit */ }
  applyLook()
  subs.forEach((s) => s())
}

export function applyLook(): void {
  if (typeof document === 'undefined') return
  const d = document.documentElement
  if (prefs.theme === 'system') delete d.dataset.theme
  else d.dataset.theme = prefs.theme
  d.dataset.accent = prefs.accent
  d.lang = prefs.lang
  // The bar above the app on iPhone follows the chosen theme, not only the system one.
  const dark = { light: '#F6F5F3', dark: '#161618' }
  document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach((m) => {
    m.content = dark[prefs.theme === 'system' ? (m.media.includes('dark') ? 'dark' : 'light') : prefs.theme]
  })
  if (isMacApp) void native('theme', { theme: prefs.theme }).catch(() => {})
}

export const usePrefs = (): Prefs => useSyncExternalStore((f) => (subs.add(f), () => subs.delete(f)), getPrefs, getPrefs)
