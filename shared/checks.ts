// What the app found when it checked the translations Claude wrote in a turn: the turn's verdict. One shape for the
// server that checks, the book that keeps it (agent_turn.checks, as the prototype wrote it) and the page that shows it.
import { z } from "zod"

/** Something wrong with a paragraph's translation that was not wrong when the turn began. */
export const Failure = z.discriminatedUnion("kind", [
  /** The source has a glossary term, and the translation has none of its agreed forms. */
  z.strictObject({ segmentId: z.int(), kind: z.literal("term"), term: z.string(), forms: z.array(z.string()) }),
  /** A note is placed at words of the translation, and those words are gone. */
  z.strictObject({ segmentId: z.int(), kind: z.literal("note"), noteId: z.int(), noteKind: z.enum(["author", "translator"]), quote: z.string() }),
])
export type Failure = z.infer<typeof Failure>

export const Checks = z.strictObject({
  /** The paragraphs that were checked, or were to be. */
  checked: z.array(z.int()),
  /** What each check found, in order. All but the last were sent back to Claude; the last is the verdict. */
  rounds: z.array(z.array(Failure)),
  /** The version each paragraph checked had when it was, by its id: one at another version now has changed since.
   *  Verdicts kept before 2026-12-20 have none. */
  versions: z.record(z.string(), z.int()).optional(),
  /** It could not be checked, and why: never a pass. */
  error: z.string().optional(),
})
export type Checks = z.infer<typeof Checks>
