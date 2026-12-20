// What a rule is: one thing that can be wrong with what is written, found by reading alone (docs/assistant.md §7). The
// same rule runs wherever what is written is judged, so its answer cannot differ from place to place. A rule reads the
// change and what of the book it is given (CheckView), never the book itself: the server gives it from the database, a
// test from a few lines.
import type { Failure } from "../checks.ts"
import type { GlossaryEntry } from "../glossary-rule.ts"

/** How much a failure weighs. invalid: never written. fix: Claude is sent back to it. note: said, and nothing more. */
export type Level = "invalid" | "fix" | "note"

/** A paragraph's translation as it was before the turn and as it is now (or would be after a write). */
export interface Change {
  segmentId: number
  source: string
  before: string
  after: string
}

/** What of the book a rule may read besides the change. */
export interface CheckView {
  glossary: GlossaryEntry[]
  /** The notes placed in a paragraph's translation, and the words each is placed at. */
  placedNotes(segmentId: number): { id: number; kind: "author" | "translator"; quote: string }[]
}

export type FailureOf<K extends Failure["kind"]> = Extract<Failure, { kind: K }>

export interface Rule<K extends Failure["kind"] = Failure["kind"]> {
  /** The failures it finds are of this kind: the rule's name. */
  kind: K
  level: Level
  /** What is wrong in the change that was not before it: what was wrong already is not the writer's doing, and may be
   *  how the translator wants it. */
  check(change: Change, view: CheckView): FailureOf<K>[]
  /** One line for Claude: where, what, and what would make it right. */
  tell(failure: FailureOf<K>): string
}
