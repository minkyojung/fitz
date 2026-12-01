// What is laid over a text — terms, and later notes — as pieces to draw: never a character more or less than the text.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { Doc } from "../shared/protocol.ts"
import { layText, type Run } from "../shared/text-layers.ts"
import { docText } from "./command-kit.ts"

const EM = [{ type: "italic" }]
const text = (value: string, marks?: { type: string }[]) => ({ type: "text" as const, text: value, ...(marks && { marks }) })
const docOf = (...blocks: ReturnType<typeof text>[][]): Doc => ({ type: "doc", content: blocks.map((content) => ({ type: "paragraph" as const, content })) })
const span = (start: number, end: number, value: string) => ({ start, end, value })
/** As it reads: a mark in brackets with its values after a bar, italic between stars. */
const shown = (blocks: Run<string>[][]) =>
  blocks.map((runs) => runs.map((run) => {
    const inner = run.pieces.map((p) => (p.italic ? `*${p.text}*` : p.text)).join("")
    return run.values ? `[${inner}|${run.values.join(",")}]` : inner
  }).join(""))

describe("what is laid over a text", () => {
  test("with nothing laid over it, a text is its blocks, italic where it is marked", () => {
    assert.deepEqual(shown(layText(docOf([text("The "), text("Ledger", EM), text(" was")], [text("wrong")]), [])), ["The *Ledger* was", "wrong"])
    assert.deepEqual(layText(docOf([]), []), [[]], "an empty block is a block")
    assert.deepEqual(layText({ type: "doc", content: [{ type: "paragraph" }, { type: "paragraph", content: [text("a")] }] }, []).length, 2)
  })

  test("a span is one mark around its words, whole even where italic begins or ends within it", () => {
    const doc = docOf([text("The "), text("Ledger", EM), text(" was wrong")])
    assert.deepEqual(shown(layText(doc, [span(4, 10, "a")])), ["The [*Ledger*|a] was wrong"])
    assert.deepEqual(shown(layText(doc, [span(0, 7, "a"), span(11, 14, "b")])), ["[The *Led*|a]*ger* [was|b] wrong"])
    assert.deepEqual(shown(layText(doc, [span(7, 14, "a")])), ["The *Led*[*ger* was|a] wrong"])
  })

  test("spans that overlap are one mark with all their values; spans that only touch are two", () => {
    const doc = docOf([text("Banana Man Street")])
    assert.deepEqual(shown(layText(doc, [span(0, 10, "Banana Man"), span(7, 10, "Man"), span(7, 17, "Man Street")])), ["[Banana Man Street|Banana Man,Man Street,Man]"])
    assert.deepEqual(shown(layText(doc, [span(7, 10, "Man"), span(0, 10, "Banana Man")])), ["[Banana Man|Banana Man,Man] Street"], "in whatever order they are given")
    assert.deepEqual(shown(layText(doc, [span(0, 6, "a"), span(6, 10, "b")])), ["[Banana|a][ Man|b] Street"])
  })

  test("offsets are into the whole text; a span over the break between blocks is a mark in each", () => {
    const doc = docOf([text("one two")], [text("three")], [], [text("four")])
    assert.equal(docText(doc), "one two\nthree\n\nfour")
    assert.deepEqual(shown(layText(doc, [span(8, 13, "a")])), ["one two", "[three|a]", "", "four"])
    assert.deepEqual(shown(layText(doc, [span(4, 18, "a")])), ["one [two|a]", "[three|a]", "", "[fou|a]r"])
  })

  test("a span that is not of the text is cut to it, or is not there", () => {
    const doc = docOf([text("one")])
    assert.deepEqual(shown(layText(doc, [span(-5, 1, "a"), span(2, 99, "b")])), ["[o|a]n[e|b]"])
    assert.deepEqual(shown(layText(doc, [span(1, 1, "a"), span(2, 1, "b"), span(9, 12, "c")])), ["one"])
    assert.deepEqual(shown(layText(doc, [span(0, 3, "a"), span(1, 1, "b")])), ["[one|a]"], "nor is it part of a mark it stands in")
  })

  test("whatever is laid over it, the text is the text: every character once, marked as its spans say, italic as it was", () => {
    let seed = 11
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n
    for (let i = 0; i < 4000; i++) {
      const doc = docOf(...Array.from({ length: 1 + rnd(3) }, () => Array.from({ length: rnd(4) }, () => text("가나다라마바 사".slice(0, 1 + rnd(7)), rnd(3) ? undefined : EM))))
      const whole = docText(doc)
      const spans = Array.from({ length: rnd(5) }, (_, k) => {
        const start = rnd(whole.length + 2) - 1
        return span(start, start + rnd(8), String(k))
      })
      const before = structuredClone({ doc, spans })
      const blocks = layText(doc, spans)
      assert.deepEqual({ doc, spans }, before, "what was given is not changed")
      assert.equal(blocks.map((runs) => runs.map((run) => run.pieces.map((p) => p.text).join("")).join("")).join("\n"), whole)
      const italics = doc.content.map((b) => (b.content ?? []).flatMap((n) => [...n.text].map(() => n.marks !== undefined)))
      blocks.forEach((runs, b) => assert.deepEqual(runs.flatMap((run) => run.pieces.flatMap((p) => [...p.text].map(() => p.italic))), italics[b]))
      let at = 0
      for (const runs of blocks) {
        for (const run of runs) {
          assert.ok(run.pieces.length && run.pieces.every((p) => p.text), "no empty piece")
          const length = run.pieces.reduce((n, p) => n + p.text.length, 0)
          for (let c = at; c < at + length; c++) {
            const over = spans.filter((s) => s.start <= c && c < s.end).map((s) => s.value)
            assert.ok(over.every((v) => run.values?.includes(v)), "marked with every span over it")
            assert.equal(over.length > 0, run.values !== null, "and only where there is one")
          }
          at += length
        }
        at += 1
      }
    }
  })
})
