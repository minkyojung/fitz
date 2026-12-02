// Changing some words of a document: the rest of it stays as it was.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { Doc } from "../shared/protocol.ts"
import { RequestError } from "./book.ts"
import { docText } from "../shared/doc.ts"
import { replaceRange } from "./command-kit.ts"

const EM = [{ type: "italic" }]
const text = (value: string, marks?: { type: string }[]) => ({ type: "text" as const, text: value, ...(marks && { marks }) })
const docOf = (...blocks: ReturnType<typeof text>[][]): Doc => ({ type: "doc", content: blocks.map((content) => ({ type: "paragraph" as const, content })) })

describe("replacing a range of a document's text", () => {
  //                 0123 45 678          9…
  const d = docOf([text("알파 "), text("베타", EM), text(" 감마")], [text("델타 엡실론")])
  const before = structuredClone(d)
  const refused = (e: unknown) => e instanceof RequestError && e.status === 400 && /two blocks/.test(e.message)

  test("only the range changes: the other words, the other blocks and their marks stay", () => {
    assert.equal(docText(d), "알파 베타 감마\n델타 엡실론")
    assert.deepEqual(replaceRange(d, 0, 2, "처음"), docOf([text("처음 "), text("베타", EM), text(" 감마")], [text("델타 엡실론")]))
    assert.deepEqual(replaceRange(d, 9, 11, "Delta"), docOf([text("알파 "), text("베타", EM), text(" 감마")], [text("Delta 엡실론")]), "in the second block")
    assert.deepEqual(replaceRange(d, 12, 15, "끝"), docOf([text("알파 "), text("베타", EM), text(" 감마")], [text("델타 끝")]), "up to the end")
    assert.deepEqual(d, before, "what was given is not changed")
  })

  test("the new words take the marks of the first they replace", () => {
    assert.deepEqual(replaceRange(d, 3, 5, "B"), docOf([text("알파 "), text("B", EM), text(" 감마")], [text("델타 엡실론")]))
    assert.deepEqual(replaceRange(d, 1, 4, "X"), docOf([text("알X"), text("타", EM), text(" 감마")], [text("델타 엡실론")]), "begun before the marked words")
    assert.deepEqual(replaceRange(d, 4, 7, "X"), docOf([text("알파 "), text("베X", EM), text("마")], [text("델타 엡실론")]), "begun inside them")
  })

  test("a piece left empty goes, and pieces left side by side with the same marks are one", () => {
    // left apart, the editor would join them when it loads the paragraph, and take that for a change of the translator's
    assert.deepEqual(replaceRange(d, 3, 5, ""), docOf([text("알파  감마")], [text("델타 엡실론")]))
    assert.deepEqual(replaceRange(d, 1, 6, "X"), docOf([text("알X감마")], [text("델타 엡실론")]))
    const two = docOf([text("가", EM), text("나"), text("다", EM)])
    assert.deepEqual(replaceRange(two, 1, 2, ""), docOf([text("가다", EM)]))
  })

  test("a range across two blocks is refused", () => {
    assert.throws(() => replaceRange(d, 7, 12, "x"), refused)
    assert.throws(() => replaceRange(d, 8, 9, "x"), refused, "the break between blocks is not a word")
    assert.throws(() => replaceRange(d, 12, 99, "x"), refused, "past the end")
  })

  test("what comes out is a document as the protocol has it, and reads as the text with the range replaced", () => {
    const whole = docText(d)
    for (let from = 0; from < whole.length; from++)
      for (let to = from + 1; to <= whole.length; to++) {
        if (whole.slice(from, to).includes("\n")) {
          assert.throws(() => replaceRange(d, from, to, "새"), refused)
          continue
        }
        for (const put of ["새말", ""]) {
          const out = replaceRange(d, from, to, put)
          Doc.parse(out)
          assert.equal(docText(out), whole.slice(0, from) + put + whole.slice(to), `${from}–${to}`)
          for (const block of out.content) for (const node of block.content ?? []) assert.ok(node.text, "no empty piece")
        }
      }
  })
})
