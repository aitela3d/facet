import { readFileSync, readdirSync, statSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { YELLOW_TOP, GRAY } from '../src/cube/colors'
import { apply, geometry, invert, solved } from '../src/cube/model'
import { CasePic, MovePic } from '../src/cube/pictures'
import { CASES, EXTRA } from '../src/data/algs'
import { csvCell, exportCsv, exportJson, parseImport } from '../src/data/transfer'
import { en } from '../src/i18n/en'
import { format } from '../src/i18n'
import { ru } from '../src/i18n/ru'
import { EXAM_SIZE, MOVE_LEVELS, MOVE_POOL, algPool, algQuestions, moveQuestions } from '../src/learn/exam'
import { movesOf, parseBlocks, splitLessons } from '../src/learn/markdown'
import { DEFAULT_PREFS, SOUND_SETS, cleanPrefs } from '../src/prefs'
import { stateBefore } from '../src/screens/Other'
import { EVENTS, PEAK, loudness, make, type Material, type SoundEvent } from '../src/sound/material'
import type { Rec } from '../src/store/types'

const file = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8')

describe('dictionaries', () => {
  it('have the same keys and the same variables', () => {
    expect(Object.keys(en)).toEqual(Object.keys(ru))
    const vars = (s: string) => [...new Set([...s.matchAll(/\{(\w+)/g)].map((m) => m[1]))].sort()
    for (const k of Object.keys(ru) as (keyof typeof ru)[]) {
      expect(vars(en[k]), k).toEqual(vars(ru[k]))
      expect(en[k], k).not.toMatch(/[а-яё]/i)
    }
  })
  it('plural forms', () => {
    const f = (n: number) => format('ru', '{n} {n|сборка|сборки|сборок}', { n })
    expect([1, 2, 5, 11, 21, 112, 0].map(f)).toEqual(['1 сборка', '2 сборки', '5 сборок', '11 сборок', '21 сборка', '112 сборок', '0 сборок'])
    expect([1, 2].map((n) => format('en', '{n} {n|solve|solves}', { n }))).toEqual(['1 solve', '2 solves'])
  })
  it('no interface text outside the dictionaries, every key is used', () => {
    const root = new URL('../src', import.meta.url).pathname
    const files = (d: string): string[] => readdirSync(d).flatMap((f) => (statSync(`${d}/${f}`).isDirectory() ? files(`${d}/${f}`) : /\.tsx?$/.test(f) ? [`${d}/${f}`] : []))
    let all = ''
    for (const f of files(root)) {
      if (f.includes('/i18n/ru') || f.includes('/i18n/en')) continue
      const code = readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, '')
      all += code
      // The names of languages are always written in their own language.
      expect(code.replace("label: 'Русский'", ''), f).not.toMatch(/[а-яё]/i)
      expect([...code.matchAll(/>\s*([A-Za-z][a-z]{2,}[^<>{}=()]*)<\//g)].map((m) => m[1]).filter((x) => x !== 'Facet'), f).toEqual([])
    }
    const prefixes = [...all.matchAll(/`([\w.-]+\.)\$\{/g)].map((m) => m[1]!)
    const unused = Object.keys(ru).filter((k) => !all.includes(`'${k}'`) && !prefixes.some((p) => k.startsWith(p)) && !/^(exam|level)\./.test(k))
    expect(unused).toEqual([])
  })
})

describe('lessons', () => {
  const [a, b] = ['ru', 'en'].map((l) => splitLessons(file(`../../content/lessons.${l}.md`))) as [ReturnType<typeof splitLessons>, ReturnType<typeof splitLessons>]
  it('Russian and English have the same structure and the same moves', () => {
    expect(a.length).toBe(7)
    const shape = (x: typeof a) => x.map((l) => ({ n: l.n, blocks: parseBlocks(l.body).map((k) => (k.kind === 'table' ? `table${k.rows.length}` : k.kind === 'p' ? 'p' : `${k.kind}${k.items.map((i) => i.sub.length)}`)) }))
    expect(shape(b)).toEqual(shape(a))
    const codes = (x: typeof a) => x.map((l) => [...l.body.matchAll(/`([^`]+)`/g)].map((m) => m[1]))
    expect(codes(b)).toEqual(codes(a))
  })
  it('formulas in the lessons are the ones from the data file', () => {
    expect(a[5]!.body).toContain(EXTRA.find((e) => e.id === '222-sune')!.alg)
    const inserts = parseBlocks(a[3]!.body).flatMap((k) => (k.kind === 'ol' ? k.items.flatMap((i) => i.sub) : [])).map((s) => s.replace(/`/g, ''))
    expect(inserts.sort()).toEqual(CASES.filter((c) => c.set === 'F2L' && c.tier === 'base').map((c) => c.alg).sort())
  })
  it('every move in the tables gets a picture', () => {
    expect(movesOf('`r`, `l`, `u`')).toEqual(['r', 'l', 'u'])
    expect(movesOf('`R` and more')).toEqual([])
    const pics = new Set(Object.values(MOVE_POOL).flat().map((m) => renderToStaticMarkup(<MovePic move={m} />)))
    expect(pics.size).toBe(new Set(Object.values(MOVE_POOL).flat()).size)
  })
})

describe('pictures', () => {
  const fills = (html: string) => [...html.matchAll(/<(?:rect|polygon)[^>]*fill="(#[0-9A-F]{6})"/gi)].map((m) => m[1]!)
  it.each(CASES.map((c) => [c.id, c] as const))('%s shows its facelets', (_, c) => {
    const got = fills(renderToStaticMarkup(<CasePic c={c} />)).slice(1) // the first one is the body
    if (c.set === 'F2L') {
      const g = geometry(3)
      const want = g.stickers.flatMap((s, i) => {
        if (!['U', 'F', 'R'].includes(s.face)) return []
        const isPair = [c.corner!.pos, c.edge!.pos].some((p) => p.every((v, k) => v * 2 === s.pos[k]))
        const slot = s.pos[0] === 2 && s.pos[2] === 2
        return [isPair || (s.pos[1] < 2 && !slot) ? YELLOW_TOP[c.facelets[i]!]! : GRAY]
      })
      expect(got).toEqual(want)
      // What is drawn grey must not hide a piece of the pair.
      g.stickers.forEach((s, i) => { if (s.pos[1] === 2 && c.facelets[i] === 'D') expect(c.corner!.pos.every((v, k) => v * 2 === s.pos[k])).toBe(true) })
      return
    }
    const col = (x: string) => (c.set === 'OLL' ? (x === 'U' ? YELLOW_TOP.U! : GRAY) : YELLOW_TOP[x]!)
    // Top face, then the top rows of R, F, L, B.
    const order = [...Array(9).keys(), 9, 10, 11, 18, 19, 20, 36, 37, 38, 45, 46, 47]
    expect(got.slice(0, 21)).toEqual(order.map((i) => col(c.facelets[i]!)))
  })
  it('extra formulas solve what their pictures show', () => {
    for (const e of EXTRA) {
      const n = e.puzzle === '2x2' ? 2 : 4
      const colours = (s: string) => s.match(new RegExp(`.{${n * n}}`, 'g'))!.every((f) => new Set(f).size === 1)
      expect(colours(apply(apply(solved(n), invert(e.alg), n), e.alg, n)), e.id).toBe(true)
      expect(stateBefore(e)).not.toBe(solved(n))
    }
  })
})

describe('exams', () => {
  it('moves: 20 questions, four different options, one right', () => {
    for (const l of MOVE_LEVELS) for (let k = 0; k < 30; k++) {
      const qs = moveQuestions(l)
      expect(qs.length).toBe(EXAM_SIZE)
      for (const q of qs) {
        expect(new Set(q.options).size).toBe(4)
        expect(q.options).toContain(q.answer)
      }
    }
  })
  it('formulas: options come from the same set', () => {
    const known = (id: string) => ['pll-t', 'oll-21', 'f2l-1', 'pll-h'].includes(id)
    for (const l of ['base', 'PLL', 'OLL', 'known'] as const) for (let k = 0; k < 10; k++)
      for (const q of algQuestions(algPool(l, known))) {
        expect(new Set(q.options).size).toBe(4)
        expect(q.options).toContain(q.answer)
        expect(new Set(q.options.map((o) => o.split('-')[0])).size).toBe(1)
      }
  })
})

describe('sounds', () => {
  const RATE = 48000
  const db = (x: number) => 20 * Math.log10(x)
  const each = (f: (set: Material, e: SoundEvent, ch: [Float32Array, Float32Array]) => void) => { for (const s of SOUND_SETS) for (const e of EVENTS) f(s, e, make(s, e, RATE)) }
  it('are clean: no overload, no clicks at the ends, no broken numbers', () => each((s, e, ch) => {
    for (const c of ch) {
      expect(c.every(Number.isFinite), `${s} ${e}`).toBe(true)
      const peak = c.reduce((a, v) => Math.max(a, Math.abs(v)), 0)
      expect(peak).toBeLessThanOrEqual(PEAK + 1e-6)
      expect(peak).toBeGreaterThan(0.01)
      expect(Math.abs(c[c.length - 1]!)).toBe(0)
    }
  }))
  it('are short, except for the record', () => each((s, e, [l]) => {
    const peak = l.reduce((a, v) => Math.max(a, Math.abs(v)), 0)
    const end = l.findLastIndex((v) => Math.abs(v) > peak / 10) / RATE
    expect(end, `${s} ${e}`).toBeLessThan(e === 'record' ? 0.45 : 0.3)
  }))
  it('sets are equally loud, and a button is quieter than the end of a solve', () => {
    for (const e of EVENTS) {
      const v = SOUND_SETS.map((s) => loudness(make(s, e, RATE), RATE))
      expect(Math.max(...v) - Math.min(...v), e).toBeLessThan(3)
    }
    for (const s of SOUND_SETS) expect(loudness(make(s, 'stop', RATE), RATE) - loudness(make(s, 'press', RATE), RATE)).toBeGreaterThan(3)
    expect(db(PEAK)).toBeLessThan(-8)
  })
  it('touches are never a single electronic tone and never repeat exactly', () => {
    for (const s of SOUND_SETS) {
      expect(make(s, 'press', RATE, 1)[0]).not.toEqual(make(s, 'press', RATE, 2)[0])
      const x = make(s, 'press', RATE)[0].subarray(0, 4096)
      const p: number[] = []
      for (let k = 8; k < 400; k++) { let a = 0, b = 0; x.forEach((v, i) => { const w = (2 * Math.PI * k * i) / 4096; a += v * Math.cos(w); b += v * Math.sin(w) }); p.push(a * a + b * b) }
      const at = p.indexOf(Math.max(...p))
      expect(p.slice(Math.max(0, at - 2), at + 3).reduce((a, b) => a + b) / p.reduce((a, b) => a + b), s).toBeLessThan(0.5)
    }
  })
  it('an old choice of a removed set becomes wood', () => {
    expect(cleanPrefs({ soundSet: 'stone' }).soundSet).toBe('wood')
    expect(cleanPrefs({ soundSet: 'drop', sound: false })).toMatchObject({ soundSet: 'wood', sound: false })
  })
})

describe('export', () => {
  const rec: Rec<'solve'> = { id: 'a', type: 'solve', updatedAt: 5, deleted: false, dev: 'd', payload: { at: 0, ms: 12345, penalty: 2, scramble: "R U'", note: '=1+1, "да"', splits: [2000, 8000, 10000, 12345] } }
  it('CSV is quoted and safe', () => {
    expect(csvCell('=SUM(A1)')).toBe("'=SUM(A1)")
    const [head, row] = exportCsv([rec]).replace('\ufeff', '').split('\r\n')
    expect(head!.split(',').length).toBe(10)
    expect(row).toBe(`1970-01-01T00:00:00.000Z,14.34+,12.345,plus2,2.000,6.000,2.000,2.345,R U',"'=1+1, ""да"""`)
  })
  it('JSON comes back and holds no key', () => {
    const text = exportJson([rec], { ...DEFAULT_PREFS, lang: 'en' })
    expect(text).not.toMatch(/token|github/i)
    const r = parseImport(text)
    expect(r.ok && r.records).toEqual([rec])
    expect(r.ok && r.prefs.lang).toBe('en')
    expect(parseImport('hello')).toEqual({ ok: false, reason: 'format' })
    expect(parseImport('{"app":"facet","v":99,"records":[]}')).toEqual({ ok: false, reason: 'newer' })
    expect(parseImport('null')).toEqual({ ok: false, reason: 'format' })
  })
})
