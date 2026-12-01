import { Fragment } from "react"

import type { Doc } from "@shared/protocol.ts"
import { layText, type Span } from "@shared/text-layers.ts"

/** The text as the database holds it: one block per paragraph, italic where it is marked — and, where spans are laid over
 *  it, whatever `mark` draws around their words. Not a character is added: clicks and selections are counted by it. */
export function DocText<T>({ doc, spans = [], mark }: {
  doc: Doc
  spans?: Span<T>[]
  mark?: (values: T[], words: React.ReactNode) => React.ReactNode
}) {
  return layText(doc, spans).map((runs, i) => (
    <p key={i}>
      {runs.map((run, j) => {
        const words = run.pieces.map((piece, k) => (piece.italic ? <em key={k}>{piece.text}</em> : piece.text))
        return <Fragment key={j}>{run.values && mark ? mark(run.values, words) : words}</Fragment>
      })}
    </p>
  ))
}
