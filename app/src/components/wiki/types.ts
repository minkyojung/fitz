// The book's wiki as the page shows it: entries (who and what the book is about), facts (one sentence each, with where it
// is said), the outside sources facts lean on, and the inbox of what Claude found and the translator has not taken yet.
// The design is in hamburg/.context/book-wiki.md. These shapes are the page's, for the gallery; the protocol will give
// the same ones when the server has them.

export type EntryKind = "person" | "org" | "place" | "work" | "other" | "event"


export interface WikiEntry {
  id: string
  kind: EntryKind
  /** The Korean name, as the glossary or the translation has it. */
  name: string
  /** The names the source calls it by. */
  names: string[]
  /** Who or what it is, in a sentence or two (Korean): what a page about it opens with. */
  summary?: string
}

/** Where a fact is said: a paragraph of the book, an outside source, or a sum worked out. */
export type Evidence =
  | { kind: "book"; segmentId: number; quote: string }
  | { kind: "source"; sourceId: string; quote: string }
  | { kind: "calc"; text: string }

export type FactTag = "author-view" | "computed-date" | "needs-source" | "memo" | "conversion" | "allusion" | "differs"

export const TAG_LABEL: Record<FactTag, string> = {
  "author-view": "Author’s view",
  "computed-date": "Computed date",
  "needs-source": "Needs a source",
  memo: "Translation memo",
  conversion: "Conversion",
  allusion: "Allusion",
  differs: "Differs from the book",
}

export interface WikiFact {
  id: string
  /** One sentence, in Korean. */
  text: string
  /** As precise as is known: 1899, 1899-03, 1899-03-30; a trailing ~ is “about”. */
  date?: string
  tags: FactTag[]
  /** The chapter it is said in (its first paragraph's). */
  chapter?: number
  entryIds: string[]
  evidence: Evidence[]
}

/** 1: a record of the time (a court's opinion); 2: a study of it; 3: an encyclopedia. */
export type Tier = 1 | 2 | 3

export interface WikiSource {
  id: string
  tier: Tier
  title: string
  publisher: string
  url: string
  /** It cites this book: it cannot show the book is right. */
  citesThisBook?: boolean
}

/** What Claude found, waiting for the translator: a fact to add, or a source for a fact already there. */
export type InboxItem =
  | { id: string; kind: "fact"; fact: WikiFact }
  | { id: string; kind: "source"; factId: string; sourceId: string; quote: string; reading: string; tag?: FactTag }

/** A sentence of an article, and the facts it is written from: every sentence has at least one. */
export interface ArticleSentence {
  text: string
  factIds: string[]
}

/** An entry's page as prose, an encyclopedia's way: written by Claude from the entry's facts alone, then read and kept or
 *  changed by the translator. The facts are its notes. */
export interface Article {
  entryId: string
  /** "draft" until the translator has read it. */
  status: "draft" | "kept"
  lead: ArticleSentence[]
  sections: { title: string; sentences: ArticleSentence[] }[]
}

export interface Wiki {
  entries: WikiEntry[]
  facts: WikiFact[]
  sources: WikiSource[]
  inbox: InboxItem[]
  articles?: Article[]
}

/** The order of a timeline: by the date as written, “about” as if exact. */
export const dateKey = (fact: WikiFact) => (fact.date ?? "9999").replace("~", "")

export const factsOf = (wiki: Wiki, entryId: string) => wiki.facts.filter((f) => f.entryIds.includes(entryId)).sort((a, b) => dateKey(a).localeCompare(dateKey(b)))
