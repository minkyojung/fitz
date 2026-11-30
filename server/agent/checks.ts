// The checks on what Claude wrote in a turn: the app runs them, Claude's word is not evidence (docs/assistant.md §7).
// Pure reading, so the same book gives the same verdict. Two rules, both ones Claude can act on:
//   term  the source has a glossary term, and the translation has none of its agreed forms
//   note  a note is placed at words of the translation, and those words are gone
// Only what is wrong now and was not before the turn: what was wrong already is not Claude's doing, and may be how the
// translator wants it.
import { acceptedForms, missingForms, termPattern } from "../../shared/glossary-rule.ts"
import type { BookReader } from "../book.ts"

export type Failure =
  | { segmentId: number; kind: "term"; term: string; forms: string[] }
  | { segmentId: number; kind: "note"; noteId: number; noteKind: "author" | "translator"; quote: string }

/** What is wrong with the paragraphs Claude wrote; [] when nothing is. `before` names them, each with its translation
 *  as it was when the turn began ("" for none). One that is not there any more is an error: it cannot be checked. */
export function checkTranslations(book: BookReader, before: ReadonlyMap<number, string>): Failure[] {
  const glossary = book.listGlossary()
  return [...before].flatMap(([id, was]): Failure[] => {
    const { sourceText, targetText } = book.getSegments([id])[0]!
    const now = targetText ?? ""
    if (!now.trim()) return []
    const inSource = glossary.filter((entry) => termPattern(entry.term).test(sourceText))
    const missingBefore = new Set(missingForms(inSource, was).map((entry) => entry.term))
    const terms = missingForms(inSource, now).filter((entry) => !missingBefore.has(entry.term))
    const notes = book.placedNotes(id).filter((note) => was.includes(note.quote) && !now.includes(note.quote))
    return [
      ...terms.map((entry) => ({ segmentId: id, kind: "term" as const, term: entry.term, forms: acceptedForms(entry) })),
      ...notes.map((note) => ({ segmentId: id, kind: "note" as const, noteId: note.id, noteKind: note.kind, quote: note.quote })),
    ]
  })
}

/** The failures as Claude is told them when its turn is sent back: where, what, and what would make it right — and
 *  leave to say one is right as it is, so that a right translation is not rewritten and the translator's word is not
 *  overruled by the glossary. */
export function reasonFor(failures: Failure[]): string {
  const line = (f: Failure) => {
    if (f.kind === "note") return `- ¶${f.segmentId}: ${f.noteKind === "author" ? "an author's" : "a translator's"} note is placed at “${f.quote}” in the translation, and those words are gone. Keep them, so the note keeps its place.`
    const [agreed, ...also] = f.forms
    return `- ¶${f.segmentId}: the source has “${f.term}”; the glossary's agreed form is “${agreed}”${also.length ? ` (also accepted: ${also.join(", ")}), and the translation has none of them.` : ", and the translation does not have it."}`
  }
  return [
    "fitz checked the translations you wrote this turn and found:",
    ...failures.map(line),
    "Fix these with edit_translation, or with set_translation where more must change (read the paragraph again for its version), then stop. If one is right as it is (a term used in another sense, or wording the translator asked you for), leave it, say why in one line and stop.",
  ].join("\n")
}
