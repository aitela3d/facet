import { Fragment } from 'react'

/** Formula by blocks. A block never breaks over a line; whole-cube turns are highlighted. */
export function AlgText({ blocks, variant = '' }: { blocks: readonly string[]; variant?: 'lg' | 'plain' | '' }) {
  return (
    <div className={`alg ${variant}`} translate="no">
      {blocks.map((b, i) => {
        const moves = b.split(' ')
        return (
          <span key={i} style={moves.length > 9 ? { whiteSpace: 'normal' } : undefined}>
            {moves.map((m, k) => <Fragment key={k}>{k > 0 && ' '}{/^[xyz]/.test(m) ? <b>{m}</b> : m}</Fragment>)}
          </span>
        )
      })}
    </div>
  )
}
