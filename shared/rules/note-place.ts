// A note is placed at words of the translation, and those words are gone.
import type { Rule } from "./rule.ts"

export const notePlace: Rule<"note"> = {
  kind: "note",
  level: "fix",
  check({ segmentId, before, after }, { placedNotes }) {
    return placedNotes(segmentId)
      .filter((note) => before.includes(note.quote) && !after.includes(note.quote))
      .map((note) => ({ segmentId, kind: "note", noteId: note.id, noteKind: note.kind, quote: note.quote }))
  },
  tell(f) {
    return `- ¶${f.segmentId}: ${f.noteKind === "author" ? "an author's" : "a translator's"} note is placed at “${f.quote}” in the translation, and those words are gone. Keep them, so the note keeps its place.`
  },
}
