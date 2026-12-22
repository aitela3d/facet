export type Penalty = 0 | 2 | 'DNF'
export interface Solve { at: number; ms: number; penalty: Penalty; scramble: string; splits?: number[]; note?: string }
export type Mode = 'speed' | 'recog'
export type Rating = 1 | 2 | 3
export interface Attempt { at: number; caseId: string; mode: Mode; ms: number; rating?: Rating }
export type Status = 'new' | 'learning' | 'known'
export interface StatusRec { caseId: string; status: Status }
export interface AlgRec { caseId: string; alg: string | null }
export interface ExamRec { at: number; kind: string; score: number; total: number }
export interface SettingRec { key: string; value: unknown }

export interface Payloads { solve: Solve; attempt: Attempt; status: StatusRec; alg: AlgRec; exam: ExamRec; setting: SettingRec }
export type RecType = keyof Payloads
export const REC_TYPES: readonly RecType[] = ['solve', 'attempt', 'status', 'alg', 'exam', 'setting']

/** The unit of storage and sync. `dev` is the device that wrote this version. */
export interface Rec<T extends RecType = RecType> { id: string; type: T; updatedAt: number; deleted: boolean; dev: string; payload: Payloads[T] }

/** What "clear the data" removes. Options and own formulas are not results: they stay. */
const RESULTS: readonly RecType[] = ['solve', 'attempt', 'status', 'exam']
/** The record that says "start from zero". Its time is the moment: every result up to it is void on every device. */
export const CLEARED = 'setting:cleared'
export const isVoid = (r: Rec, clearedAt: number) => clearedAt > 0 && r.updatedAt <= clearedAt && RESULTS.includes(r.type)
export const isResult = (r: Rec) => RESULTS.includes(r.type)

export const SCHEMA = 1

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x)
const isStr = (x: unknown): x is string => typeof x === 'string'
const isObj = (x: unknown): x is Record<string, unknown> => !!x && typeof x === 'object' && !Array.isArray(x)

const PAYLOAD_OK: Record<RecType, (p: Record<string, unknown>) => boolean> = {
  solve: (p) => isNum(p.at) && isNum(p.ms) && p.ms >= 0 && (p.penalty === 0 || p.penalty === 2 || p.penalty === 'DNF') && isStr(p.scramble)
    && (p.splits === undefined || (Array.isArray(p.splits) && p.splits.length === 4 && p.splits.every(isNum))) && (p.note === undefined || isStr(p.note)),
  attempt: (p) => isNum(p.at) && isNum(p.ms) && p.ms >= 0 && isStr(p.caseId) && (p.mode === 'speed' || p.mode === 'recog') && (p.rating === undefined || p.rating === 1 || p.rating === 2 || p.rating === 3),
  status: (p) => isStr(p.caseId) && (p.status === 'new' || p.status === 'learning' || p.status === 'known'),
  alg: (p) => isStr(p.caseId) && (p.alg === null || isStr(p.alg)),
  exam: (p) => isNum(p.at) && isStr(p.kind) && isNum(p.score) && isNum(p.total),
  setting: (p) => isStr(p.key),
}

/** Everything that comes from a file or the network goes through here. */
export function isRec(x: unknown): x is Rec {
  return isObj(x) && isStr(x.id) && x.id.length > 0 && x.id.length < 100 && REC_TYPES.includes(x.type as RecType) && isNum(x.updatedAt)
    && typeof x.deleted === 'boolean' && isStr(x.dev) && isObj(x.payload) && PAYLOAD_OK[x.type as RecType](x.payload)
}

/** Last writer wins. Equal times are settled the same way on every device. */
export function newer(a: Rec, b: Rec): Rec {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b
  if (a.dev !== b.dev) return a.dev > b.dev ? a : b
  return JSON.stringify(a) >= JSON.stringify(b) ? a : b
}

export const monthOf = (ms: number): string => {
  const d = new Date(ms)
  return Number.isNaN(d.getTime()) ? '1970-01' : `${String(d.getUTCFullYear()).padStart(4, '0')}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
}
