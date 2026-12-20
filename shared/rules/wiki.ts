// The rules on the book's wiki: what a fact or an article may not be (docs/assistant.md §7, hamburg/.context/book-wiki.md).
// Pure reading, as the rules on translations are: the wiki, and the book's source as `book` gives it. Not yet run on
// anything kept — the wiki is not in the book yet; when it is, its writes are checked by these before they are asked
// about, as translations are.
import type { Wiki } from "../wiki.ts"
import { numbersIn } from "./number-words.ts"
import type { Level } from "./rule.ts"

export type WikiRuleId = "cite-exists" | "link-exists" | "cite-every" | "numbers" | "cites-this-book"

/** Something wrong in the wiki: by which rule, how much it weighs, and where (“fact 12”, “the article on entry 3”),
 *  said in a line. */
export interface WikiFinding {
  rule: WikiRuleId
  level: Level
  at: string
  says: string
}

/** What of the book the rules read: a paragraph's source, or none for one that is not there. */
export interface WikiBook {
  sourceText(segmentId: number): string | undefined
}

interface WikiRule {
  id: WikiRuleId
  level: Level
  check(wiki: Wiki, book: WikiBook): { at: string; says: string }[]
}

/** How often `quote` is in `text`, none overlapping. */
const timesIn = (text: string, quote: string) => (quote ? text.split(quote).length - 1 : 0)

/** An article's sentences, each with where it stands. */
const sentencesOf = (article: NonNullable<Wiki["articles"]>[number]) => [
  ...article.lead.map((sentence) => ({ where: "lead", sentence })),
  ...article.sections.flatMap((section) => section.sentences.map((sentence) => ({ where: section.title, sentence }))),
]
const opening = (text: string) => `“${text.length > 24 ? `${text.slice(0, 24)}…` : text}”`

const RULES: WikiRule[] = [
  {
    // a fact rests on what is there: the words it quotes, once in their paragraph — or the quote could be anywhere, or
    // made up — and a source that is kept
    id: "cite-exists",
    level: "invalid",
    check({ facts, sources }, book) {
      return facts.flatMap((fact) => {
        if (!fact.evidence.length) return [{ at: `fact ${fact.id}`, says: "it rests on nothing: a fact has at least one piece of evidence" }]
        return fact.evidence.flatMap((e) => {
          if (e.kind === "source") return sources.some((s) => s.id === e.sourceId) ? [] : [{ at: `fact ${fact.id}`, says: `it cites source ${e.sourceId}, which is not kept` }]
          if (e.kind !== "book") return []
          const text = book.sourceText(e.segmentId)
          if (text === undefined) return [{ at: `fact ${fact.id}`, says: `it cites ¶${e.segmentId}, which is not in the book` }]
          const n = timesIn(text, e.quote)
          return n === 1 ? [] : [{ at: `fact ${fact.id}`, says: `“${e.quote}” is ${n === 0 ? "not" : `${n} times`} in ¶${e.segmentId}` }]
        })
      })
    },
  },
  {
    // what is named is there: the entries a fact is about, an article's entry, the facts an article cites
    id: "link-exists",
    level: "invalid",
    check({ entries, facts, articles = [] }) {
      const entry = new Set(entries.map((e) => e.id))
      const fact = new Set(facts.map((f) => f.id))
      return [
        ...facts.flatMap((f) => f.entryIds.filter((id) => !entry.has(id)).map((id) => ({ at: `fact ${f.id}`, says: `it is about entry ${id}, which is not in the wiki` }))),
        ...articles.flatMap((a) => [
          ...(entry.has(a.entryId) ? [] : [{ at: `the article on entry ${a.entryId}`, says: "the article's entry is not in the wiki" }]),
          ...sentencesOf(a).flatMap(({ where, sentence }) =>
            sentence.factIds.filter((id) => !fact.has(id)).map((id) => ({ at: `the article on entry ${a.entryId}`, says: `${where}: ${opening(sentence.text)} cites ${id}, which is not a fact` })),
          ),
        ]),
      ]
    },
  },
  {
    // an article says only what its facts do: every sentence cites some, and each about the article's entry
    id: "cite-every",
    level: "fix",
    check({ facts, articles = [] }) {
      return articles.flatMap((a) =>
        sentencesOf(a).flatMap(({ where, sentence }) => {
          if (!sentence.factIds.length) return [{ at: `the article on entry ${a.entryId}`, says: `${where}: ${opening(sentence.text)} cites nothing` }]
          return sentence.factIds.flatMap((id) => {
            const f = facts.find((fact) => fact.id === id)
            return f && !f.entryIds.includes(a.entryId) ? [{ at: `the article on entry ${a.entryId}`, says: `${where}: ${opening(sentence.text)} cites ${id}, which is not about this entry` }] : []
          })
        }),
      )
    },
  },
  {
    // a number nothing says cannot come in: a fact's are in where it is said (the paragraphs it quotes, whole, as a
    // year is often a sentence before the words quoted; an outside source's quote; the sum worked out) — but for a fact
    // already marked as needing a source; an article sentence's are in the facts it cites
    id: "numbers",
    level: "fix",
    check({ facts, articles = [] }, book) {
      const factIssues = facts.flatMap((f) => {
        if (f.tags.includes("needs-source")) return []
        const said = new Set(f.evidence.flatMap((e) => numbersIn(e.kind === "calc" ? e.text : e.kind === "book" ? (book.sourceText(e.segmentId) ?? e.quote) : e.quote)))
        return [...new Set(numbersIn(f.text))].filter((n) => !said.has(n)).map((n) => ({ at: `fact ${f.id}`, says: `it has ${n}, which its evidence does not` }))
      })
      const articleIssues = articles.flatMap((a) =>
        sentencesOf(a).flatMap(({ where, sentence }) => {
          const said = new Set(sentence.factIds.flatMap((id) => numbersIn(facts.find((f) => f.id === id)?.text ?? "")))
          return [...new Set(numbersIn(sentence.text))].filter((n) => !said.has(n)).map((n) => ({ at: `the article on entry ${a.entryId}`, says: `${where}: ${opening(sentence.text)} has ${n}, which no fact it cites has` }))
        }),
      )
      return [...factIssues, ...articleIssues]
    },
  },
  {
    // a source that cites this book cannot show the book is right: said, so the fact is not taken as confirmed by it
    id: "cites-this-book",
    level: "note",
    check({ facts, sources }) {
      const citing = new Set(sources.filter((s) => s.citesThisBook).map((s) => s.id))
      return facts.flatMap((f) => f.evidence.flatMap((e) => (e.kind === "source" && citing.has(e.sourceId) ? [{ at: `fact ${f.id}`, says: `source ${e.sourceId} cites this book, so it cannot confirm it` }] : [])))
    },
  },
]

/** Everything the rules find in the wiki, rule by rule; [] when nothing is. */
export const checkWiki = (wiki: Wiki, book: WikiBook): WikiFinding[] =>
  RULES.flatMap((rule) => rule.check(wiki, book).map((found) => ({ rule: rule.id, level: rule.level, ...found })))
