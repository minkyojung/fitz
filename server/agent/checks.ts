// The checks on what Claude wrote in a turn: the app runs them, Claude's word is not evidence (docs/assistant.md §7).
// Pure reading, so the same book gives the same verdict. The rules are in shared/rules: here the book is read for them.
import type { Failure } from "../../shared/checks.ts"
import { runChecks, tell } from "../../shared/rules/index.ts"
import type { BookReader } from "../book.ts"

/** What is wrong with the paragraphs Claude wrote; [] when nothing is. `before` names them, each with its translation
 *  as it was when the turn began ("" for none). One that is not there any more is an error: it cannot be checked. */
export function checkTranslations(book: BookReader, before: ReadonlyMap<number, string>): Failure[] {
  const changes = [...before].map(([segmentId, was]) => {
    const { sourceText, targetText } = book.getSegments([segmentId])[0]!
    return { segmentId, source: sourceText, before: was, after: targetText ?? "" }
  })
  return runChecks(changes, { glossary: book.listGlossary(), placedNotes: (id) => book.placedNotes(id) })
}

/** What would be wrong with a paragraph if Claude's write were made: the same rules, from its translation when the turn
 *  began, so the card says what the turn's end would. */
export function checkWrite(book: BookReader, segmentId: number, before: string, after: string): Failure[] {
  return runChecks([{ segmentId, source: book.getSegments([segmentId])[0]!.sourceText, before, after }], { glossary: book.listGlossary(), placedNotes: (id) => book.placedNotes(id) })
}

/** The failures as Claude is told them when its turn is sent back: where, what, and what would make it right — and
 *  leave to say one is right as it is, so that a right translation is not rewritten and the translator's word is not
 *  overruled by the glossary. */
export function reasonFor(failures: Failure[]): string {
  return [
    "fitz checked the translations you wrote this turn and found:",
    ...failures.map(tell),
    "Fix these with edit_translation, or with set_translation where more must change (read the paragraph again for its version), then stop. If one is right as it is (a term used in another sense, or wording the translator asked you for), leave it, say why in one line and stop.",
  ].join("\n")
}
