import { Fragment } from "react"

import type { Doc } from "@shared/protocol.ts"
import { layText, type Point, type Shade, type Span } from "@shared/text-layers.ts"

/** The text as the database holds it: one block per paragraph, italic where it is marked — and, where spans are laid over
 *  it, whatever `mark` draws around their words; where points are laid between its characters, whatever `point` draws
 *  there, which must be no text. Not a character is added: clicks and selections are counted by it. */
export function DocText<T, P = never>({ doc, spans = [], mark, points = [], point, shades = [], shade }: {
  doc: Doc
  spans?: Span<T>[]
  mark?: (values: T[], words: React.ReactNode) => React.ReactNode
  points?: Point<P>[]
  point?: (values: P[]) => React.ReactNode
  /** Words laid under shades (shared/text-layers.ts): drawn by `shade` with the tints over them, inside whatever marks
   *  them. */
  shades?: Shade[]
  shade?: (words: React.ReactNode, tints: string[]) => React.ReactNode
}) {
  return layText(doc, spans, points, shades).map((runs, i) => (
    <p key={i}>
      {runs.map((run, j) => {
        if ("points" in run) return <Fragment key={j}>{point?.(run.points)}</Fragment>
        const words = run.pieces.map((piece, k) => {
          const text = piece.italic ? <em key={k}>{piece.text}</em> : piece.text
          return piece.tints && shade ? <Fragment key={k}>{shade(text, piece.tints)}</Fragment> : text
        })
        return <Fragment key={j}>{run.values && mark ? mark(run.values, words) : words}</Fragment>
      })}
    </p>
  ))
}
