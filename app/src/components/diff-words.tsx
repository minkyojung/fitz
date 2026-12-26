import { Fragment } from "react"

import { diffWords } from "@shared/diff-text.ts"

const MARKED = { del: "bg-destructive/10 text-destructive", ins: "bg-primary/10 no-underline" } as const

/** What changed from one text to another, word by word: what was taken out struck through, what was put in marked. */
export function DiffWords({ before, after }: { before: string; after: string }) {
  return diffWords(before, after).map((part, i) => {
    if (part.kind === "same") return <span key={i}>{part.text}</span>
    // the words are marked, the space after them is not
    const words = part.text.trimEnd()
    const Mark = part.kind
    return (
      <Fragment key={i}>
        <Mark className={MARKED[part.kind]}>{words}</Mark>
        {part.text.slice(words.length)}
      </Fragment>
    )
  })
}
