import type { NoteMark } from "@shared/note-marks.ts"

/** The notes at one place in a translation, as a raised label after the words: numbers for an author's, a star for the
 *  translator's; those not placed (at the end) in brackets, or faint if all are. An empty element — its label is drawn by
 *  CSS, out of the flow — so the text is the text and no line moves for it, read or edited; clicks go through to the
 *  words beneath. */
export function NoteMarks({ marks }: { marks: NoteMark[] }) {
  const placed = marks.filter((m) => !m.pending).map((m) => m.label)
  const pending = marks.filter((m) => m.pending).map((m) => m.label)
  const label = placed.length ? `${placed.join(",")}${pending.length ? `·(${pending.join(",")})` : ""}` : pending.join(",")
  return (
    <span
      data-note-mark={marks.map((m) => m.id).join(" ")}
      data-label={label}
      data-pending={placed.length ? undefined : ""}
      aria-hidden
      className="relative after:pointer-events-none after:absolute after:-top-[0.7em] after:left-px after:font-sans after:text-[0.625rem] after:leading-none after:font-medium after:whitespace-nowrap after:text-muted-foreground after:content-[attr(data-label)] data-pending:after:opacity-50"
    />
  )
}
