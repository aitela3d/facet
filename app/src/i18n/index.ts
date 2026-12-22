import { getPrefs, usePrefs, type Lang } from '../prefs'
import type { L10n } from '../data/algs'
import { ru } from './ru'
import { en } from './en'

export type Key = keyof typeof ru
export const DICT: Record<Lang, Record<Key, string>> = { ru, en }
export type Vars = Record<string, string | number>

/** Texts may contain {name} and plural forms: {n|сборка|сборки|сборок} or {n|solve|solves}. */
export function format(lang: Lang, text: string, vars: Vars = {}): string {
  return text.replace(/\{(\w+)((?:\|[^|}]*)*)\}/g, (_, name: string, forms: string) => {
    const v = vars[name]
    if (!forms) return String(v ?? '')
    const list = forms.slice(1).split('|')
    const rule = new Intl.PluralRules(lang).select(Number(v))
    return (rule === 'one' ? list[0] : rule === 'few' ? list[1] : list[list.length - 1]) ?? ''
  })
}

export const translate = (lang: Lang, key: Key, vars?: Vars): string => format(lang, DICT[lang][key], vars)
export const t = (key: Key, vars?: Vars): string => translate(getPrefs().lang, key, vars)

export interface I18n {
  lang: Lang
  t: (key: Key, vars?: Vars) => string
  /** Picks the current language from a data field. */
  l: (x: L10n) => string
  /** Number with the decimal sign of the language. */
  num: (x: number, digits?: number) => string
}
export function useI18n(): I18n {
  const { lang } = usePrefs()
  return {
    lang,
    t: (k, v) => translate(lang, k, v),
    l: (x) => x[lang],
    num: (x, d = 1) => x.toFixed(d).replace('.', lang === 'ru' ? ',' : '.'),
  }
}
