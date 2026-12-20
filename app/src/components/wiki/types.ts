// The book's wiki as the page shows it. Its shapes are shared (shared/wiki.ts): the rules that check it and the server
// use the same ones. What is the page's alone is here.
import type { FactTag, Wiki, WikiFact } from "@shared/wiki.ts"

export type * from "@shared/wiki.ts"

export const TAG_LABEL: Record<FactTag, string> = {
  "author-view": "Author’s view",
  "computed-date": "Computed date",
  "needs-source": "Needs a source",
  memo: "Translation memo",
  conversion: "Conversion",
  allusion: "Allusion",
  differs: "Differs from the book",
}

/** The order of a timeline: by the date as written, “about” as if exact. */
export const dateKey = (fact: WikiFact) => (fact.date ?? "9999").replace("~", "")

export const factsOf = (wiki: Wiki, entryId: number) => wiki.facts.filter((f) => f.entryIds.includes(entryId)).sort((a, b) => dateKey(a).localeCompare(dateKey(b)))
