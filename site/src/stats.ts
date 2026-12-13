// What the book's history counts, and none of its words: counted on the development copy of the book in translation
// with `node scripts/edit-stats.ts <book.db>` — the changes kept in its log by who made them (ops.byActor), the versions
// of its translations saved (segmentVersions.rows), its memos.
export const COUNTED_ON = "12 December 2026"
export const COUNTS: { value: number; what: string }[] = [
  { value: 579, what: "changes by the translator" },
  { value: 300, what: "changes by the agent" },
  { value: 508, what: "versions of a paragraph saved" },
  { value: 32, what: "memos: what was in doubt, and what was decided" },
]
