// The book's wiki: entries (who and what the book is about), facts (one sentence each, with where it is said), the
// outside sources facts lean on, the inbox of what Claude found and the translator has not taken yet, and articles
// written from the facts. One shape for the book that keeps it (server/wiki.ts, book version 6), the rules that check
// it (shared/rules/wiki.ts) and the page that shows it. The design is in hamburg/.context/book-wiki.md.
import { z } from "zod"

export const ENTRY_KINDS = ["person", "org", "place", "work", "other", "event"] as const
export type EntryKind = (typeof ENTRY_KINDS)[number]

export const WikiEntry = z.strictObject({
  id: z.int(),
  kind: z.enum(ENTRY_KINDS),
  /** The Korean name, as the glossary or the translation has it. */
  name: z.string(),
  /** The names the source calls it by: the glossary's terms that name it (glossary.entry_id). */
  names: z.array(z.string()),
  /** Who or what it is, in a sentence or two (Korean): what a page about it opens with. */
  summary: z.string().optional(),
})
export type WikiEntry = z.infer<typeof WikiEntry>

/** Where a fact is said: a paragraph of the book, an outside source, or a sum worked out. */
export const Evidence = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("book"), segmentId: z.int(), quote: z.string().min(1).max(2000) }),
  z.strictObject({ kind: z.literal("source"), sourceId: z.int(), quote: z.string().min(1).max(2000) }),
  z.strictObject({ kind: z.literal("calc"), text: z.string().trim().min(1).max(2000) }),
])
export type Evidence = z.infer<typeof Evidence>

export const FACT_TAGS = ["author-view", "computed-date", "needs-source", "memo", "conversion", "allusion", "differs"] as const
export type FactTag = (typeof FACT_TAGS)[number]

/** As precise as is known: 1899, 1899-03, 1899-03-30; a trailing ~ is “about”. */
export const FactDate = z.string().regex(/^\d{4}(-\d{2}(-\d{2})?)?~?$/, "a date: 1899, 1899-03 or 1899-03-30, ~ after for “about”")

export const WikiFact = z.strictObject({
  id: z.int(),
  /** One sentence, in Korean. */
  text: z.string(),
  date: FactDate.optional(),
  tags: z.array(z.enum(FACT_TAGS)),
  /** The chapter it is said in (`chapter.id`): that of the first paragraph it quotes, in the order of the book. */
  chapter: z.int().optional(),
  entryIds: z.array(z.int()),
  evidence: z.array(Evidence),
})
export type WikiFact = z.infer<typeof WikiFact>

/** 1: a record of the time (a court's opinion); 2: a study of it; 3: an encyclopedia. */
export const Tier = z.union([z.literal(1), z.literal(2), z.literal(3)])
export type Tier = z.infer<typeof Tier>

export const WikiSource = z.strictObject({
  id: z.int(),
  tier: Tier,
  title: z.string(),
  publisher: z.string(),
  url: z.string(),
  /** It cites this book: it cannot show the book is right. */
  citesThisBook: z.boolean().optional(),
})
export type WikiSource = z.infer<typeof WikiSource>

/** A page of the web Claude read, as a source the wiki does not have yet: taken into the wiki, it becomes one — or is the
 *  one the wiki has at its address. */
export const FoundPage = z.strictObject({ url: z.url({ protocol: /^https?$/ }).max(2000), title: z.string().trim().min(1).max(500), publisher: z.string().trim().min(1).max(500), tier: Tier })
export type FoundPage = z.infer<typeof FoundPage>
/** What a fact Claude found rests on: what a fact of the wiki may, or the words of a page of the web it read. */
export const FoundEvidence = z.discriminatedUnion("kind", [...Evidence.options, z.strictObject({ kind: z.literal("web"), page: FoundPage, quote: z.string().min(1).max(2000) })])
export type FoundEvidence = z.infer<typeof FoundEvidence>
/** A fact Claude found, as it waits in the wiki's inbox (docs/wiki-inbox.md §2): a fact as the wiki keeps one, but for the
 *  number it gets when it is taken and the chapter its evidence says, and resting on pages of the web it read too. */
export const FoundFact = WikiFact.omit({ id: true, chapter: true }).extend({ text: z.string().trim().min(1).max(2000), evidence: z.array(FoundEvidence).min(1).max(20) })
export type FoundFact = z.infer<typeof FoundFact>
/** A source Claude found for a fact already in the wiki: the words of it that say so, and how Claude reads them. */
export const FoundSource = z.strictObject({ factId: z.int(), sourceId: z.int(), quote: z.string().trim().min(1).max(2000), reading: z.string().trim().min(1).max(2000), tag: z.enum(FACT_TAGS).optional() })
export type FoundSource = z.infer<typeof FoundSource>

/** A fact as the translator writes it on taking something from the wiki's inbox. */
const TakenFact = z.strictObject({ text: z.string().trim().min(1).max(2000), date: FactDate.nullable().default(null), tags: z.array(z.enum(FACT_TAGS)).max(FACT_TAGS.length).default([]) })
/** Where something waiting in the wiki's inbox is taken (docs/wiki-inbox.md §3): into a fact the wiki has — its evidence
 *  added to it —, as a new fact about an entry it has, or as a new entry and a new fact. A note's new fact is the
 *  translator's sentence; one Claude found is as it was found, unless the translator gives one. */
export const TakeInto = z.discriminatedUnion("to", [
  z.strictObject({ to: z.literal("fact"), factId: z.int() }),
  z.strictObject({ to: z.literal("entry"), entryId: z.int(), fact: TakenFact.optional() }),
  z.strictObject({
    to: z.literal("new"),
    entry: z.strictObject({ kind: z.enum(ENTRY_KINDS), name: z.string().trim().min(1).max(200), terms: z.array(z.string().min(1).max(200)).max(50).default([]) }),
    fact: TakenFact.optional(),
  }),
])
export type TakeInto = z.infer<typeof TakeInto>

/** What Claude found, waiting for the translator: a fact to add, or a source for a fact already there. Not kept in the
 *  book yet. */
export type InboxItem =
  | { id: number; kind: "fact"; fact: WikiFact }
  | { id: number; kind: "source"; factId: number; sourceId: number; quote: string; reading: string; tag?: FactTag }

/** A sentence of an article, and the facts it is written from: every sentence has at least one. */
export interface ArticleSentence {
  text: string
  factIds: number[]
}

/** An entry's page as prose, an encyclopedia's way: written by Claude from the entry's facts alone, then read and kept or
 *  changed by the translator. The facts are its notes. Not kept in the book yet. */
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

const InboxCommon = {
  id: z.int(),
  /** Its chapter: its own, or its paragraph's. */
  chapterId: z.int(),
  /** Its paragraph; none for what Claude found of a chapter as a whole. */
  segmentId: z.int().nullable(),
  /** What Claude's finding was looked for from. */
  parentId: z.int().nullable(),
  state: z.enum(["open", "done", "canceled"]),
  resolution: z.enum(["taken", "merged", "dropped", "duplicate"]).nullable(),
  closedAt: z.string().nullable(),
  /** Taken: the fact it became or went into — none once that fact was taken out of the wiki. */
  factId: z.int().nullable(),
  createdAt: z.string(),
}
/** What is in the wiki's inbox, as the book keeps it (docs/wiki-inbox.md §2), left out and taken too: the translator's
 *  note on words of the source — where they are, as a memo's are (shared/anchor.ts), at its paragraph's version then —,
 *  or a fact or a source Claude found. */
export const KeptInboxItem = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("note"), ...InboxCommon,
    anchor: z.strictObject({ exact: z.string(), prefix: z.string(), suffix: z.string(), start: z.int(), end: z.int() }),
    version: z.int(),
    body: z.string(),
  }),
  z.strictObject({ kind: z.literal("fact"), ...InboxCommon, fact: FoundFact }),
  z.strictObject({ kind: z.literal("source"), ...InboxCommon, source: FoundSource }),
])
export type KeptInboxItem = z.infer<typeof KeptInboxItem>

/** The wiki as the book keeps it now: its entries, facts and sources, and its inbox by chapter, in the order of the book
 *  — in a chapter, what is of the chapter as a whole first, then by paragraph and by where the words are. */
export const KeptWiki = z.strictObject({ entries: z.array(WikiEntry), facts: z.array(WikiFact), sources: z.array(WikiSource), inbox: z.array(KeptInboxItem) })
export type KeptWiki = z.infer<typeof KeptWiki>
