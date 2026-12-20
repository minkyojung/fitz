// The book's wiki: entries (who and what the book is about), facts (one sentence each, with where it is said), the
// outside sources facts lean on, the inbox of what Claude found and the translator has not taken yet, and articles
// written from the facts. One shape for the rules that check it (shared/rules/wiki.ts), the page that shows it, and the
// server once it keeps it. The design is in hamburg/.context/book-wiki.md.

export type EntryKind = "person" | "org" | "place" | "work" | "other" | "event"

export interface WikiEntry {
  id: number
  kind: EntryKind
  /** The Korean name, as the glossary or the translation has it. */
  name: string
  /** The names the source calls it by: the glossary's terms that name it (glossary.entry_id). */
  names: string[]
  /** Who or what it is, in a sentence or two (Korean): what a page about it opens with. */
  summary?: string
}

/** Where a fact is said: a paragraph of the book, an outside source, or a sum worked out. */
export type Evidence =
  | { kind: "book"; segmentId: number; quote: string }
  | { kind: "source"; sourceId: number; quote: string }
  | { kind: "calc"; text: string }

export type FactTag = "author-view" | "computed-date" | "needs-source" | "memo" | "conversion" | "allusion" | "differs"

export interface WikiFact {
  id: number
  /** One sentence, in Korean. */
  text: string
  /** As precise as is known: 1899, 1899-03, 1899-03-30; a trailing ~ is “about”. */
  date?: string
  tags: FactTag[]
  /** The chapter it is said in (its first paragraph's). */
  chapter?: number
  entryIds: number[]
  evidence: Evidence[]
}

/** 1: a record of the time (a court's opinion); 2: a study of it; 3: an encyclopedia. */
export type Tier = 1 | 2 | 3

export interface WikiSource {
  id: number
  tier: Tier
  title: string
  publisher: string
  url: string
  /** It cites this book: it cannot show the book is right. */
  citesThisBook?: boolean
}

/** What Claude found, waiting for the translator: a fact to add, or a source for a fact already there. */
export type InboxItem =
  | { id: number; kind: "fact"; fact: WikiFact }
  | { id: number; kind: "source"; factId: number; sourceId: number; quote: string; reading: string; tag?: FactTag }

/** A sentence of an article, and the facts it is written from: every sentence has at least one. */
export interface ArticleSentence {
  text: string
  factIds: number[]
}

/** An entry's page as prose, an encyclopedia's way: written by Claude from the entry's facts alone, then read and kept or
 *  changed by the translator. The facts are its notes. */
export interface Article {
  entryId: number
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
