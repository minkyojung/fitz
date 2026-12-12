// What the book's history counts, and none of its words (docs/demo.md §3, scene 7): to be counted on the book in
// translation by scripts/edit-stats.ts, which is not written yet. Until then these are stand-ins, and the page says so.

export type Stats = {
  /** The day they were counted, as YYYY-MM-DD. */
  countedOn: string
  /** Stand-ins, not counts: the page marks them as such beside the day. */
  placeholder: boolean
  counts: { label: string; value: number }[]
}

// TODO: the real counts and the day they were counted, then placeholder: false
export const stats: Stats = {
  countedOn: "2026-12-12", // TODO
  placeholder: true, // TODO
  counts: [
    { label: "Edits by the translator", value: 1000 }, // TODO
    { label: "Edits by Claude", value: 100 }, // TODO
    { label: "Versions saved", value: 1000 }, // TODO
    { label: "Memos", value: 10 }, // TODO
  ],
}
