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
  /** Its text, cut where italic or a shade begins or ends: `tints`, those of the shades over it, where any is. */
  pieces: { text: string; italic: boolean; tints?: string[] }[]
}

/** Some of a text laid under as a shade: like italic, over the words, inside marks and never cutting them (a note's words
 *  shaded, a term among them one mark still). By offsets into the plain text, as a span's. */
export interface Shade {
  start: number
  end: number
  /** What it shades: shades of different tints over the same words are each there (a note's words, and a memo's). */
  tint: string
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

/** A place in a text, between two of its characters (an offset into its plain text, as a span's), and what is laid there. */
export interface Point<P> {
  at: number
  value: P
}

/** A place in a block where points are laid: no text of its own. */
export interface PointRun<P> {
  points: P[]
}

/** What a block is drawn as: runs of its text, and the places between them where points are laid. */
export type Laid<T, P = never> = Run<T> | PointRun<P>

/** A document's blocks as the runs to draw, with the spans laid over them, the points laid between their characters, and
 *  the shades laid under their words. A mark over the break between blocks is a mark in each; one that is not of the text
 *  is cut to it. Points at one place are one; a point at a block's end is in that block, after the break it begins the
 *  next; one inside a mark cuts it in two; one that is not of the text is not there. A shade cuts pieces, not runs. */
export function layText<T>(doc: Doc, spans: Span<T>[]): Run<T>[][]
export function layText<T, P>(doc: Doc, spans: Span<T>[], points: Point<P>[], shades?: Shade[]): Laid<T, P>[][]
export function layText<T, P>(doc: Doc, spans: Span<T>[], points: Point<P>[] = [], shades: Shade[] = []): Laid<T, P>[][] {
  const marks = marksOf(spans)
  /** The tints over `offset`, each once, in the order their shades were laid; none, undefined. */
  const tintsAt = (offset: number) => {
    const tints = [...new Set(shades.filter((s) => s.start <= offset && offset < s.end).map((s) => s.tint))]
    return tints.length ? tints : undefined
  }
  // where a shade begins or ends: a piece ends there
  const edges = [...new Set(shades.flatMap((s) => [s.start, s.end]))]
  const pointsAt = new Map<number, P[]>()
  for (const point of points) pointsAt.set(point.at, [...(pointsAt.get(point.at) ?? []), point.value])
  let blockStart = 0
  return doc.content.map((block) => {
    const nodes = block.content ?? []
    const runs: Laid<T, P>[] = []
    let at = blockStart
    let under: (typeof marks)[number] | undefined
    /** The points laid at `offset`, once; the text after them is a run of its own. */
    const pointHere = (offset: number) => {
      const here = pointsAt.get(offset)
      if (!here) return
      runs.push({ points: here })
      pointsAt.delete(offset)
      under = undefined
    }
    for (const node of nodes) {
      const italic = node.marks?.some((mark) => mark.type === "italic") ?? false
      const end = at + node.text.length
      for (let from = at; from < end; ) {
        pointHere(from)
        const mark = marks.find((m) => m.start <= from && from < m.end)
        // up to where this mark ends, or the next begins, or a point is laid
        const nextPoint = Math.min(...[...pointsAt.keys()].filter((offset) => offset > from))
        const nextEdge = Math.min(...edges.filter((offset) => offset > from))
        const to = Math.min(end, nextPoint, nextEdge, mark ? mark.end : (marks.find((m) => m.start > from)?.start ?? end))
        const tints = tintsAt(from)
        const piece = { text: node.text.slice(from - at, to - at), italic, ...(tints && { tints }) }
        const run = runs.at(-1)
        if (run && "pieces" in run && mark === under) run.pieces.push(piece)
        else runs.push({ values: mark?.values ?? null, pieces: [piece] })
        under = mark
        from = to
      }
      at = end
    }
    pointHere(at)
    blockStart = at + 1
    return runs
  })
}
