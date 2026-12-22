import { Fragment, type ReactNode } from 'react'
import { parseMove } from '../cube/model'
import { MovePic } from '../cube/pictures'

export interface Lesson { n: number; title: string; body: string }
export type Block =
  | { kind: 'p'; text: string }
  | { kind: 'ul' | 'ol'; items: { text: string; sub: string[] }[] }
  | { kind: 'table'; head: string[]; rows: string[][] }

/** The lesson file: "## 3. Title" starts a lesson. */
export function splitLessons(src: string): Lesson[] {
  return src.split(/^## /m).slice(1).map((s) => {
    const [first = '', ...rest] = s.split('\n')
    const m = /^(\d+)\.\s+(.*)$/.exec(first.trim())
    return { n: Number(m?.[1] ?? 0), title: m?.[2] ?? first.trim(), body: rest.join('\n').trim() }
  })
}

const cells = (line: string) => line.trim().replace(/^\||\|$/g, '').split('|').map((c) => c.trim())

export function parseBlocks(body: string): Block[] {
  const out: Block[] = []
  const lines = body.split('\n')
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!
    if (!line.trim()) continue
    if (line.startsWith('|')) {
      const rows: string[][] = []
      while (i < lines.length && lines[i]!.startsWith('|')) rows.push(cells(lines[i++]!))
      i--
      out.push({ kind: 'table', head: rows[0]!, rows: rows.slice(2) })
      continue
    }
    const item = /^(-|\d+\.)\s+(.*)$/.exec(line)
    if (item) {
      const items: { text: string; sub: string[] }[] = []
      while (i < lines.length) {
        const top = /^(-|\d+\.)\s+(.*)$/.exec(lines[i]!)
        const sub = /^\s+-\s+(.*)$/.exec(lines[i]!)
        if (top) items.push({ text: top[2]!, sub: [] })
        else if (sub) items[items.length - 1]!.sub.push(sub[1]!)
        else break
        i++
      }
      i--
      out.push({ kind: item[1] === '-' ? 'ul' : 'ol', items })
      continue
    }
    out.push({ kind: 'p', text: line.trim() })
  }
  return out
}

export function inline(text: string): ReactNode {
  return text.split(/(`[^`]+`|\*\*[^*]+\*\*)/).map((s, i) => {
    if (s.startsWith('`')) return <code key={i} translate="no">{s.slice(1, -1)}</code>
    if (s.startsWith('**')) return <b key={i}>{inline(s.slice(2, -2))}</b>
    return <Fragment key={i}>{s}</Fragment>
  })
}

/** Moves listed in a table cell, when the cell holds nothing else. */
export function movesOf(cell: string): string[] {
  const codes = [...cell.matchAll(/`([^`]+)`/g)].map((m) => m[1]!)
  if (!codes.length || cell.replace(/`[^`]+`/g, '').replace(/[,\s]/g, '')) return []
  try { codes.forEach((c) => parseMove(c, 3)); return codes } catch { return [] }
}

export function Markdown({ body }: { body: string }) {
  return (
    <div className="prose">
      {parseBlocks(body).map((b, i) => {
        if (b.kind === 'p') return <p key={i}>{inline(b.text)}</p>
        if (b.kind === 'table')
          return (
            <div key={i} className="moves-table" role="table">
              <div role="row" className="moves-head"><span role="columnheader">{inline(b.head[0]!)}</span><span role="columnheader">{inline(b.head[1]!)}</span></div>
              {b.rows.map((r, k) => {
                const moves = movesOf(r[0]!)
                return (
                  <div key={k} role="row">
                    <div role="cell" className={`moves ${moves.length > 2 ? 'many' : ''}`}>{moves.length ? moves.map((m) => <figure key={m}><MovePic move={m} title={m} /><figcaption><code translate="no">{m}</code></figcaption></figure>) : inline(r[0]!)}</div>
                    <div role="cell">{inline(r[1]!)}</div>
                  </div>
                )
              })}
            </div>
          )
        const Tag = b.kind
        return <Tag key={i}>{b.items.map((it, k) => <li key={k}>{inline(it.text)}{it.sub.length > 0 && <ul>{it.sub.map((s, j) => <li key={j}>{inline(s)}</li>)}</ul>}</li>)}</Tag>
      })}
    </div>
  )
}
