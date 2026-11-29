// The glossary rule: where a term occurs in the English, and whether a translation uses its agreed Korean form. The
// rule is the prototype's (its server/agent/glossaryRule.mjs); the terms here are invented.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { acceptedForms, missingForms, termPattern, type GlossaryEntry } from "../shared/glossary-rule.ts"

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
})
