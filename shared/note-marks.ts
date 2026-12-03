// A chapter's notes as they are listed under its paragraphs and marked in its translations. Where a note is now is looked
// for by its stored anchor in the translation as it is (shared/anchor.ts) — the anchor is the truth of where, and the text
// may have changed since. Nothing is drawn as text: a mark is a point between characters (shared/text-layers.ts). Pure.
import { locateAnchor } from "./anchor.ts"
import { docText } from "./doc.ts"
import type { Doc, Note } from "./protocol.ts"
import type { Point } from "./text-layers.ts"

/** What is drawn at a note's place in a translation. */
export interface NoteMark {
  id: number
  label: string
  /** Not placed, or its words are gone: drawn faintly at the end of the translation. */
  pending: boolean
}

/** A note of a paragraph, as it is listed and marked. */
export interface NoteInPlace {
  note: Note
  /** An author's note: its number in the chapter. The translator's: a star. */
  label: string
  /** Where it is in the translation now: the end of its words. null when it is not placed there, or its words are gone. */
  at: number | null
  /** It was placed, and its words are not in the translation any more. */
  lost: boolean
}

/** Each paragraph's notes in the order they are read, and the marks to lay in its translation. An author's note is
 *  numbered across the chapter in the order the translation is read: those placed by where they are, then those not
 *  placed (or lost) by where they are in the source. An untranslated paragraph has no marks; its notes are numbered all
 *  the same. `paragraphs` in the chapter's order, each with the translation shown. */
export function notesOf(paragraphs: { id: number; target: Doc | null }[], notes: Note[]): Map<number, { notes: NoteInPlace[]; points: Point<NoteMark>[] }> {
  const ofParagraph = new Map<number, Note[]>()
  for (const note of notes) ofParagraph.set(note.segmentId, [...(ofParagraph.get(note.segmentId) ?? []), note])
  // an author's note before the translator's where they meet; then the one made first
  const kindFirst = (a: Note, b: Note) => (a.kind === b.kind ? 0 : a.kind === "author" ? -1 : 1) || a.id - b.id
  const laid = new Map<number, { notes: NoteInPlace[]; points: Point<NoteMark>[] }>()
  let numbered = 0
  for (const { id, target } of paragraphs) {
    const text = target ? docText(target) : null
    const placed: { note: Note; at: number }[] = []
    const pending: { note: Note; lost: boolean }[] = []
    for (const note of ofParagraph.get(id) ?? []) {
      const found = text !== null && note.targetAnchor ? locateAnchor(text, note.targetAnchor) : null
      if (found) placed.push({ note, at: found.end })
      else pending.push({ note, lost: note.targetAnchor !== null })
    }
    placed.sort((a, b) => a.at - b.at || kindFirst(a.note, b.note))
    pending.sort((a, b) => (a.note.kind === b.note.kind ? (a.note.sourceAnchor?.start ?? Infinity) - (b.note.sourceAnchor?.start ?? Infinity) : 0) || kindFirst(a.note, b.note))
    const label = (note: Note) => (note.kind === "author" ? String(++numbered) : "*")
    const inPlace: NoteInPlace[] = [
      ...placed.map(({ note, at }) => ({ note, label: label(note), at, lost: false })),
      ...pending.map(({ note, lost }) => ({ note, label: label(note), at: null, lost })),
    ]
    const points = text === null ? [] : inPlace.map((n) => ({ at: n.at ?? text.length, value: { id: n.note.id, label: n.label, pending: n.at === null } }))
    laid.set(id, { notes: inPlace, points })
  }
  return laid
}
