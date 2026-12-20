// Where the translator is in the book, as Claude is told it with their message (docs/assistant.md §13): what "this" and
// "here" mean. The page says it in ids and the words chosen; nothing of it is trusted. What the book does not bear out
// is left out, and the rest is said in the book's own words — the chapter's title, whether a paragraph has a
// translation. Pure reading, so the same book and place give the same note.
import type { Place } from "../../shared/live-protocol.ts"
import type { Segment, Side } from "../../shared/protocol.ts"
import type { BookReader } from "../book.ts"

/** A side of a paragraph, as Claude's tools call it. */
const sideName = (side: Side) => (side === "source" ? "source" : "translation")
const textOf = (segment: Segment, side: Side) => (side === "source" ? segment.sourceText : (segment.targetText ?? ""))

/** The note said with a message: a line for the chapter and the paragraphs on screen, and one for the paragraph the
 *  translator is in or the words they chose there. null for a chapter the book does not have: there is nothing to say. */
export function describePlace(book: BookReader, { chapterId, onScreen, at }: Place): string | null {
  const chapter = book.listChapters().find((c) => c.id === chapterId)
  if (!chapter) return null
  // the chapter's own paragraphs: one of another chapter, or of none, is not where the translator is
  const paragraphs = new Map(book.listSegments(chapterId).map((s) => [s.id, s]))

  const shown = onScreen?.map((id) => paragraphs.get(id))
  const [first, last] = shown?.every((s) => s !== undefined) ? shown.toSorted((a, b) => a.idx - b.idx) : []
  const range = first && last ? (first.id === last.id ? `¶${first.id}` : `¶${first.id}–¶${last.id}`) : null
  const lines = [`The translator is in the chapter “${chapter.title}” (chapterId ${chapter.id})${range ? `, with ${range} on screen` : ""}.`]

  const segment = at && paragraphs.get(at.segmentId)
  if (at && segment) {
    const text = textOf(segment, at.side)
    if (at.words !== null && text.includes(at.words)) lines.push(`They chose these words in ¶${segment.id}'s ${sideName(at.side)}: “${at.words}”`)
    else lines.push(`They are at ¶${segment.id}, in its ${sideName(at.side)}${at.side === "target" && !text ? ", which is empty so far" : ""}.`)
  }
  return lines.join("\n")
}
