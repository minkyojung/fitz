// The glossary rule: where a term occurs in the English, and whether a translation uses its agreed Korean form. The
// rule is the prototype's (its server/agent/glossaryRule.mjs); the terms here are invented.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, test } from "node:test"

import { acceptedForms, findTerms, missingForms, termPattern, type GlossaryEntry } from "../shared/glossary-rule.ts"
import { openBook } from "./book.ts"
import { bookCopy, ofTheRealBook } from "./testing.ts"

const entry = (term: string, translation: string, aliases: string | null = null): GlossaryEntry => ({ term, translation, aliases })

describe("the glossary rule", () => {
  test("a term is found as a whole word, in any case, with a possessive or plural tail", () => {
    const ledger = termPattern("ledger")
    for (const text of ["She kept the ledger.", "The Ledger was wrong", "the ledger's pages", "the ledger’s pages", "two ledgers", "LEDGER", "(ledger)", "ledger-keeper"])
      assert.ok(ledger.test(text), text)
    for (const text of ["ledgerman", "subledger", "the ledgering", "", "ledge"])
      assert.ok(!ledger.test(text), text)
  })

  test("a term of several words, or with dots and apostrophes, is found as it is written — nothing in it is a pattern", () => {
    assert.ok(termPattern("Tom Hale Jr.").test("when Tom Hale Jr. came"))
    assert.ok(!termPattern("Tom Hale Jr.").test("when Tom Hale Jrx came"), "the dot is a dot")
    assert.ok(termPattern("N.R.").test("the N.R. bought it"))
    assert.ok(termPattern("N.R.").test("the N.R.'s men"))
    assert.ok(!termPattern("N.R.").test("the NAR bought it"))
    assert.ok(termPattern("sailor’s knot").test("a sailor’s knot held"))
    assert.ok(termPattern("C++ (x)").test("in C++ (x) code"))
    assert.ok(!termPattern("Tom Hale").test("Tom  Hale"), "spaces are as written")
  })

  test("the forms a translation may use: the agreed one first, then the aliases, trimmed, blanks dropped", () => {
    assert.deepEqual(acceptedForms(entry("Mara", "마라")), ["마라"])
    assert.deepEqual(acceptedForms(entry("Mara", "마라", "")), ["마라"])
    assert.deepEqual(acceptedForms(entry("Tom Hale", "톰 헤일", " 헤일, 헤일 선장 ,, ")), ["톰 헤일", "헤일", "헤일 선장"])
  })

  test("of the terms in the source, those whose forms are all missing from the translation", () => {
    const inspector = entry("inspector", "감찰관")
    const hale = entry("Tom Hale", "톰 헤일", "헤일")
    // Korean particles attach to the word: the form is found inside 감찰관은
    assert.deepEqual(missingForms([inspector], "감찰관은 장부를 보았다."), [])
    assert.deepEqual(missingForms([inspector], "검사관은 장부를 보았다."), [inspector])
    // an alias is as good as the agreed form
    assert.deepEqual(missingForms([hale], "헤일이 왔다."), [])
    assert.deepEqual(missingForms([inspector, hale], "누군가 왔다."), [inspector, hale])
  })

  test("no translation, or a term with no agreed form yet, is not judged; a term listed twice is judged once", () => {
    const inspector = entry("inspector", "감찰관")
    assert.deepEqual(missingForms([inspector], ""), [])
    assert.deepEqual(missingForms([inspector], "  \n "), [])
    assert.deepEqual(missingForms([entry("inspector", "  ")], "검사관"), [])
    assert.deepEqual(missingForms([inspector, entry("inspector", "감찰관")], "검사관"), [inspector])
  })

  test("where the terms are: every place of every term, its tail with it, in the order of the text", () => {
    const [ledger, hale] = [entry("ledger", "장부"), entry("Tom Hale", "톰 헤일")]
    const text = "The Ledger was Tom Hale's. Two ledgers, one ledgerman."
    const found = findTerms(text, [ledger, hale])
    assert.deepEqual(found.map((f) => [text.slice(f.start, f.end), f.entry.term]), [["Ledger", "ledger"], ["Tom Hale's", "Tom Hale"], ["ledgers", "ledger"]])
    assert.ok(found.every((f) => f.entry === ledger || f.entry === hale), "the entries themselves")
    assert.deepEqual(findTerms("nothing here", [ledger]), [])
    assert.deepEqual(findTerms("", [ledger]), [])
    assert.deepEqual(findTerms(text, []), [])
  })

  test("terms that overlap are each found: one within another, and one over another's end", () => {
    const text = "the Banana Man of Banana Man Street"
    const found = findTerms(text, [entry("Man", "사내"), entry("Banana Man", "바나나 업자"), entry("Man Street", "맨 가")])
    assert.deepEqual(found.map((f) => [f.start, f.end, f.entry.term]), [[4, 14, "Banana Man"], [11, 14, "Man"], [18, 28, "Banana Man"], [25, 35, "Man Street"], [25, 28, "Man"]])
  })

  test("a blank term is nowhere; a term with no form agreed is found all the same", () => {
    assert.deepEqual(findTerms("some  words — and  more.", [entry("", "가"), entry("  ", "나")]), [])
    assert.equal(findTerms("a crate", [entry("crate", "")]).length, 1)
  })

  test("what is found is what the checks look at, in every paragraph of the real book", ofTheRealBook, async () => {
    const dir = mkdtempSync(join(tmpdir(), "fitz-terms-"))
    const book = openBook((await bookCopy(dir, "migrated")).path)
    try {
      const glossary = book.listGlossary()
      let places = 0
      for (const chapter of book.listChapters())
        for (const { sourceText } of book.listSegments(chapter.id)) {
          const found = findTerms(sourceText, glossary)
          places += found.length
          assert.deepEqual([...new Set(found.map((f) => f.entry))].sort((a, b) => glossary.indexOf(a) - glossary.indexOf(b)), glossary.filter((e) => termPattern(e.term).test(sourceText)))
          for (const f of found) assert.match(sourceText.slice(f.start, f.end), new RegExp(`^${termPattern(f.entry.term).source}$`, "i"))
        }
      assert.ok(places > 500, "the book has its terms")
    } finally {
      book.close()
      rmSync(dir, { recursive: true, force: true })
    }
  })
})
