// What is laid over a text when it is drawn: spans of it marked, the text itself never changed. What is drawn has every
// character of the text, once and in order, and no other — where a click or a selection falls is counted by it. Pure.
import type { Doc } from "./protocol.ts"

/** Some of a text, by offsets into its plain text (blocks joined by a line break), and what is laid there. */
export interface Span<T> {
  start: number
  end: number
  value: T
}

/** A stretch of a block: inside one mark, with the values of what is laid there, or (null) inside none. */
export interface Run<T> {
  values: T[] | null
  pieces: { text: string; italic: boolean }[]
}

/** Spans as marks: those that overlap are one, with all their values. */
function marksOf<T>(spans: Span<T>[]): { start: number; end: number; values: T[] }[] {
  const marks: { start: number; end: number; values: T[] }[] = []
  for (const span of [...spans].filter((s) => s.start < s.end).sort((a, b) => a.start - b.start || b.end - a.end)) {
    const last = marks.at(-1)
    if (last && span.start < last.end) {
      last.end = Math.max(last.end, span.end)
      last.values.push(span.value)
    } else marks.push({ start: span.start, end: span.end, values: [span.value] })
  }
  return marks
}

/** A document's blocks as the runs to draw, with the spans laid over them. A mark over the break between blocks is a mark
 *  in each; one that is not of the text is cut to it. */
export function layText<T>(doc: Doc, spans: Span<T>[]): Run<T>[][] {
  const marks = marksOf(spans)
  let blockStart = 0
  return doc.content.map((block) => {
    const nodes = block.content ?? []
    const runs: Run<T>[] = []
    let at = blockStart
    let under: (typeof marks)[number] | undefined
    for (const node of nodes) {
      const italic = node.marks?.some((mark) => mark.type === "italic") ?? false
      const end = at + node.text.length
      for (let from = at; from < end; ) {
        const mark = marks.find((m) => m.start <= from && from < m.end)
        // up to where this mark ends, or the next begins
        const to = Math.min(end, mark ? mark.end : (marks.find((m) => m.start > from)?.start ?? end))
        const piece = { text: node.text.slice(from - at, to - at), italic }
        const run = runs.at(-1)
        if (run && mark === under) run.pieces.push(piece)
        else runs.push({ values: mark?.values ?? null, pieces: [piece] })
        under = mark
        from = to
      }
      at = end
    }
    blockStart = at + 1
    return runs
  })
}
