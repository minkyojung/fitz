import type { ReactNode } from "react"
import { cn } from "cn"

import type { NoteMark } from "@shared/note-marks.ts"

/** The notes at one place in a translation, as a raised label after the words: numbers for an author's, a star for the
 *  translator's; those not placed (at the end) in brackets, or faint if all are — in the notes' tint, on a ground of it
 *  (`bare`: none, where the words before it are shaded already, as in the source). An empty element — its label is drawn
 *  by CSS, out of the flow — so the text is the text and no line moves for it, read or edited; clicks go through to the
 *  words beneath. */
export function NoteMarks({ marks, bare = false }: { marks: NoteMark[]; bare?: boolean }) {
  const placed = marks.filter((m) => !m.pending).map((m) => m.label)
  const pending = marks.filter((m) => m.pending).map((m) => m.label)
  const label = placed.length ? `${placed.join(",")}${pending.length ? `·(${pending.join(",")})` : ""}` : pending.join(",")
  return (
    <span
      data-note-mark={marks.map((m) => m.id).join(" ")}
      data-label={label}
      data-pending={placed.length ? undefined : ""}
      aria-hidden
      className={cn(
        "relative after:pointer-events-none after:absolute after:-top-[0.15em] after:left-px after:px-[0.2em] after:py-[0.1em] after:font-sans after:text-[0.625rem] after:leading-none after:font-medium after:whitespace-nowrap after:text-note after:content-[attr(data-label)] data-pending:after:opacity-50",
        !bare && "after:bg-note/15",
      )}
    />
  )
}

/** The words of the source an author's note is on (the words the book's notes quote), shaded in the notes' tint: a
 *  ground under them, nothing in their flow, so a term among them is marked as it was. */
export function NoteWords({ children }: { children: ReactNode }) {
  return <span data-note-words className="-mx-0.5 rounded-sm bg-note/10 box-decoration-clone px-0.5 dark:bg-note/20">{children}</span>
}
