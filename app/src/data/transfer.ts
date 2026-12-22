import { cleanPrefs, type Prefs } from '../prefs'
import { isMacApp, native } from '../platform'
import { formatSolve, stageTimes } from '../store/stats'
import { SCHEMA, isRec, type Rec } from '../store/types'

export interface ExportFile { app: 'facet'; v: number; exportedAt: string; prefs: Prefs; records: readonly Rec[] }

/** Everything the user has made. The sync key is never part of it. */
export function exportJson(records: readonly Rec[], prefs: Prefs, now = new Date()): string {
  return JSON.stringify({ app: 'facet', v: SCHEMA, exportedAt: now.toISOString(), prefs, records } satisfies ExportFile)
}

export type ImportResult = { ok: true; records: Rec[]; prefs: Prefs } | { ok: false; reason: 'format' | 'newer' }
export function parseImport(text: string): ImportResult {
  let x: Partial<ExportFile>
  try { x = JSON.parse(text) as Partial<ExportFile> } catch { return { ok: false, reason: 'format' } }
  if (!x || x.app !== 'facet' || typeof x.v !== 'number' || !Array.isArray(x.records)) return { ok: false, reason: 'format' }
  if (x.v > SCHEMA) return { ok: false, reason: 'newer' }
  return { ok: true, records: x.records.filter(isRec), prefs: cleanPrefs(x.prefs) }
}

/** Quotes a cell. A leading = + - @ would be run as a formula by spreadsheets, so it gets an apostrophe. */
export function csvCell(v: string | number): string {
  let s = String(v)
  if (typeof v === 'string' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`
  return /[",;\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

export const CSV_HEAD = ['date', 'result', 'time_s', 'penalty', 'cross_s', 'f2l_s', 'oll_s', 'pll_s', 'scramble', 'note']
/** Solves, oldest first. Starts with a mark that makes Excel and Numbers read it as UTF-8. */
export function exportCsv(solves: readonly Rec<'solve'>[]): string {
  const s = (ms: number) => (ms / 1000).toFixed(3)
  const rows = solves.map(({ payload: p }) => [
    new Date(p.at).toISOString(), formatSolve(p), s(p.ms), p.penalty === 0 ? '' : p.penalty === 2 ? 'plus2' : 'DNF',
    ...(p.splits ? stageTimes(p.splits).map(s) : ['', '', '', '']), p.scramble, p.note ?? '',
  ])
  return `\ufeff${[CSV_HEAD, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n')}\r\n`
}

/** Returns false when the user changed their mind. */
export async function saveFile(name: string, content: string, type: string): Promise<boolean> {
  if (isMacApp) return native<boolean>('save', { name, content })
  const file = new File([content], name, { type })
  // An app on the iPhone home screen cannot download, but it can share to Files.
  if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return true } catch (e) { if ((e as Error).name === 'AbortError') return false }
  }
  const url = URL.createObjectURL(file)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 10_000)
  return true
}
