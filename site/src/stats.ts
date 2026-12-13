// What the book's history counts, and none of its words (docs/demo.md §3, scene 7): counted on the book in
// translation by scripts/edit-stats.ts.

export type Stats = {
  /** The day they were counted, as YYYY-MM-DD. */
  countedOn: string
  /** Stand-ins, not counts: the page marks them as such beside the day. */
  placeholder: boolean
  counts: { label: string; value: number }[]
}

// Counted on the development copy of the book in translation: `node scripts/edit-stats.ts <book.db>` — the changes kept
// in its log by who made them (ops.byActor), the versions of its translations saved (segmentVersions.rows), its memos.
export const stats: Stats = {
  countedOn: "2026-12-12",
  placeholder: false,
  counts: [
    { label: "Changes by the translator", value: 579 },
    { label: "Changes by the agent", value: 300 },
    { label: "Versions saved", value: 508 },
    { label: "Memos", value: 32 },
  ],
}
