// The rules on the book's wiki (shared/rules/wiki.ts) and the numbers a text says (shared/rules/number-words.ts). On
// invented text only: the book's own never comes into the repository.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { numbersIn } from "../shared/rules/number-words.ts"
import { checkWiki, type WikiFinding } from "../shared/rules/wiki.ts"
import type { Wiki, WikiFact } from "../shared/wiki.ts"

describe("the numbers a text says", () => {
  test("figures, without their separators", () => {
    assert.deepEqual(numbersIn("In 1885 she kept 1,500 crates and 3.0 tons."), ["1885", "1500", "3"])
  })

  test("English words, a run of them one number", () => {
    assert.deepEqual(numbersIn("eleven days"), ["11"])
    assert.deepEqual(numbersIn("twenty-seven boats"), ["27"])
    assert.deepEqual(numbersIn("two hundred and five men"), ["205"])
    assert.deepEqual(numbersIn("fifteen hundred"), ["1500"])
    assert.deepEqual(numbersIn("two thousand three hundred"), ["2300"])
    assert.deepEqual(numbersIn("thirty-six million stems"), ["36000000"])
  })

  test("“a” is one only before a scale; “and” joins only after one", () => {
    assert.deepEqual(numbersIn("a hundred men"), ["100"])
    assert.deepEqual(numbersIn("a twenty-dollar bill"), ["20"])
    assert.deepEqual(numbersIn("a ledger"), [])
    assert.deepEqual(numbersIn("one and two"), ["1", "2"])
  })

  test("ordinals, each a number's last word", () => {
    assert.deepEqual(numbersIn("the nineteenth century"), ["19"])
    assert.deepEqual(numbersIn("the twenty-first of March"), ["21"])
    assert.deepEqual(numbersIn("in the first six months"), ["1", "6"])
  })

  test("a figure and a scale, a month before a figure, and Korean's grouping: each one figure", () => {
    assert.deepEqual(numbersIn("$4 million in crates"), ["4000000"])
    assert.deepEqual(numbersIn("1.5 million"), ["1500000"])
    assert.deepEqual(numbersIn("on July 4, 1840"), ["7", "4", "1840"])
    assert.deepEqual(numbersIn("3만 1,755주"), ["31755"])
    assert.deepEqual(numbersIn("400만 달러"), ["4000000"])
    assert.deepEqual(numbersIn("1억 2천만"), ["120000000"])
  })

  test("punctuation between words ends a number", () => {
    assert.deepEqual(numbersIn("in 1885, eleven"), ["1885", "11"])
    assert.deepEqual(numbersIn("twenty, seven"), ["20", "7"])
  })
})

describe("the rules on the wiki", () => {
  /** An invented book: the harbor, its ledger and its inspector. */
  const PARAGRAPHS: Record<number, string> = {
    1: "The harbor woke at five. Eleven boats went out before the town did.",
    2: "Mara kept the ledger. In 1885 she counted 1,200 crates, and the ledger said so.",
    3: "The inspector came in the spring of 1886.",
  }
  const book = { sourceText: (id: number) => PARAGRAPHS[id] }
  const fact = (id: string, text: string, more: Partial<WikiFact> = {}): WikiFact => ({ id, text, tags: [], entryIds: ["mara"], evidence: [{ kind: "book", segmentId: 2, quote: "Mara kept the ledger." }], ...more })
  const wiki = (more: Partial<Wiki> = {}): Wiki => ({
    entries: [{ id: "mara", kind: "person", name: "마라", names: ["Mara"] }, { id: "harbor", kind: "place", name: "항구", names: ["harbor"] }],
    facts: [fact("f1", "마라는 장부를 맡았다."), fact("f2", "1885년 마라는 상자 1,200개를 셌다.")],
    sources: [],
    inbox: [],
    ...more,
  })
  const found = (w: Wiki) => checkWiki(w, book).map(({ rule, level, at, says }: WikiFinding) => `${level} ${rule} ${at}: ${says}`)

  test("a wiki that holds together has nothing found", () => {
    assert.deepEqual(found(wiki()), [])
  })

  test("a fact rests on words that are in their paragraph, once, and on sources that are kept — or it cannot be written", () => {
    assert.deepEqual(found(wiki({ facts: [fact("f1", "마라는 장부를 맡았다.", { evidence: [] })] })), ["invalid cite-exists f1: it rests on nothing: a fact has at least one piece of evidence"])
    assert.deepEqual(found(wiki({ facts: [fact("f1", "마라는 장부를 맡았다.", { evidence: [{ kind: "book", segmentId: 2, quote: "Mara lost the ledger." }] })] })), ["invalid cite-exists f1: “Mara lost the ledger.” is not in ¶2"])
    assert.deepEqual(found(wiki({ facts: [fact("f1", "마라는 장부를 맡았다.", { evidence: [{ kind: "book", segmentId: 2, quote: "the ledger" }] })] })), ["invalid cite-exists f1: “the ledger” is 2 times in ¶2"])
    assert.deepEqual(found(wiki({ facts: [fact("f1", "마라는 장부를 맡았다.", { evidence: [{ kind: "book", segmentId: 9, quote: "Mara" }] })] })), ["invalid cite-exists f1: it cites ¶9, which is not in the book"])
    assert.deepEqual(found(wiki({ facts: [fact("f1", "마라는 장부를 맡았다.", { evidence: [{ kind: "source", sourceId: "s1", quote: "Mara" }] })] })), ["invalid cite-exists f1: it cites source s1, which is not kept"])
  })

  test("what is named is there: a fact's entries, an article's entry, the facts an article cites", () => {
    assert.deepEqual(found(wiki({ facts: [fact("f1", "마라는 장부를 맡았다.", { entryIds: ["mara", "nobody"] })] })), ["invalid link-exists f1: it is about entry nobody, which is not in the wiki"])
    const article = { entryId: "ghost", status: "draft" as const, lead: [{ text: "유령은 장부를 맡았다.", factIds: ["f9"] }], sections: [] }
    assert.deepEqual(found(wiki({ articles: [article] })), [
      "invalid link-exists ghost: the article's entry is not in the wiki",
      "invalid link-exists ghost: lead: “유령은 장부를 맡았다.” cites f9, which is not a fact",
    ])
  })

  test("an article says only what its facts do: every sentence cites some, each about its entry", () => {
    const article = {
      entryId: "harbor", status: "draft" as const,
      lead: [{ text: "항구는 일찍 깨어났다.", factIds: [] }],
      sections: [{ title: "Ledger", sentences: [{ text: "마라가 장부를 맡았다.", factIds: ["f1"] }] }],
    }
    assert.deepEqual(found(wiki({ articles: [article] })), [
      "fix cite-every harbor: lead: “항구는 일찍 깨어났다.” cites nothing",
      "fix cite-every harbor: Ledger: “마라가 장부를 맡았다.” cites f1, which is not about this entry",
    ])
  })

  test("a fact's numbers are in where it is said — its paragraph whole, its sum, words read as numbers — but for one marked as needing a source", () => {
    const harbor = (text: string, more: Partial<WikiFact> = {}) => fact("f1", text, { entryIds: ["harbor"], evidence: [{ kind: "book", segmentId: 1, quote: "Eleven boats went out" }], ...more })
    assert.deepEqual(found(wiki({ facts: [harbor("다섯 시, 배 11척이 나갔다.")] })), [], "eleven, and the 5 of the sentence before")
    assert.deepEqual(found(wiki({ facts: [harbor("배 12척이 나갔다.")] })), ["fix numbers f1: it has 12, which its evidence does not"])
    assert.deepEqual(found(wiki({ facts: [harbor("배 12척이 나갔다.", { tags: ["needs-source"] })] })), [], "it says already that it needs a source")
    const sum = harbor("11척은 하루 22번 오갔다.", { evidence: [{ kind: "book", segmentId: 1, quote: "Eleven boats went out" }, { kind: "calc", text: "11 × 2 = 22" }] })
    assert.deepEqual(found(wiki({ facts: [sum] })), [])
  })

  test("an article sentence's numbers are in the facts it cites: a number nothing says cannot come in", () => {
    const article = { entryId: "mara", status: "draft" as const, lead: [{ text: "마라는 1885년 상자 1,200개를 셌다.", factIds: ["f2"] }, { text: "1870년부터 장부를 맡았다.", factIds: ["f1"] }], sections: [] }
    assert.deepEqual(found(wiki({ articles: [article] })), ["fix numbers mara: lead: “1870년부터 장부를 맡았다.” has 1870, which no fact it cites has"])
  })

  test("a source that cites this book is said, as it cannot confirm it", () => {
    const sources = [{ id: "s1", tier: 3 as const, title: "Harbors", publisher: "An encyclopedia", url: "https://example.org/harbors", citesThisBook: true }]
    const cited = fact("f1", "마라는 장부를 맡았다.", { evidence: [{ kind: "book", segmentId: 2, quote: "Mara kept the ledger." }, { kind: "source", sourceId: "s1", quote: "Mara kept a ledger" }] })
    assert.deepEqual(found(wiki({ sources, facts: [cited] })), ["note cites-this-book f1: source s1 cites this book, so it cannot confirm it"])
  })
})
