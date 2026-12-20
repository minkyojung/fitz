// What is laid over a text — terms, and later notes — as pieces to draw: never a character more or less than the text.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { Doc } from "../shared/protocol.ts"
import { layText, type Laid } from "../shared/text-layers.ts"
import { docText } from "../shared/doc.ts"

const EM = [{ type: "italic" }]
const text = (value: string, marks?: { type: string }[]) => ({ type: "text" as const, text: value, ...(marks && { marks }) })
const docOf = (...blocks: ReturnType<typeof text>[][]): Doc => ({ type: "doc", content: blocks.map((content) => ({ type: "paragraph" as const, content })) })
const span = (start: number, end: number, value: string) => ({ start, end, value })
/** As it reads: a mark in brackets with its values after a bar, italic between stars, a point in angle brackets, a shade in
 *  braces (with its tints after a bar, but for the tint n alone). */
const shown = (blocks: Laid<string, string>[][]) =>
  blocks.map((runs) => runs.map((run) => {
    if ("points" in run) return `<${run.points.join(",")}>`
    const inner = run.pieces.map((p) => { const t = p.italic ? `*${p.text}*` : p.text; return p.tints ? `{${t}${p.tints.every((tint) => tint === "n") ? "" : `|${p.tints.join(",")}`}}` : t }).join("")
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

  test("a point is a place between characters, with no text of its own; points at one place are one", () => {
    const doc = docOf([text("one two")])
    const point = (at: number, value: string) => ({ at, value })
    assert.deepEqual(shown(layText(doc, [], [point(3, "x"), point(7, "z"), point(3, "y")])), ["one<x,y> two<z>"])
    assert.deepEqual(shown(layText(doc, [], [point(0, "a")])), ["<a>one two"])
  })

  test("a point at a block's end is in that block; after the break it begins the next; an empty block holds its own", () => {
    const point = (at: number, value: string) => ({ at, value })
    const doc = docOf([text("one")], [], [text("two")])
    assert.equal(docText(doc), "one\n\ntwo")
    assert.deepEqual(shown(layText(doc, [], [point(3, "a")])), ["one<a>", "", "two"])
    assert.deepEqual(shown(layText(doc, [], [point(4, "b")])), ["one", "<b>", "two"])
    assert.deepEqual(shown(layText(doc, [], [point(5, "c"), point(8, "d")])), ["one", "", "<c>two<d>"])
  })

  test("a point inside a mark cuts it in two, the mark whole on either side; italic is kept", () => {
    const doc = docOf([text("one "), text("two", EM)])
    assert.deepEqual(shown(layText(doc, [span(0, 7, "m")], [{ at: 3, value: "p" }])), ["[one|m]<p>[ *two*|m]"])
    assert.deepEqual(shown(layText(doc, [span(0, 3, "m")], [{ at: 3, value: "p" }])), ["[one|m]<p> *two*"], "at a mark's end, after it")
  })

  test("a shade lies over words as italic does: inside a mark, never cutting it; over the break, in each block; not of the text, cut to it", () => {
    const doc = docOf([text("This made him a hero in "), text("Costa", EM), text(" Rica, a man")])
    // a term within the words a note is on: one mark still, part of it shaded
    const quoted = "This made him a hero in Costa Rica".length
    assert.deepEqual(shown(layText(doc, [span(24, 34, "term")], [], [{ start: 0, end: quoted, tint: "n" }])), ["{This made him a hero in }[{*Costa*}{ Rica}|term], a man"])
    // a mark that runs past the shade's end: one mark, shaded in part
    assert.deepEqual(shown(layText(doc, [span(30, 37, "t")], [], [{ start: 0, end: quoted, tint: "n" }])), ["{This made him a hero in }{*Costa*}{ }[{Rica}, a|t] man"])
    assert.deepEqual(shown(layText(docOf([text("one")], [text("two")]), [], [], [{ start: 2, end: 5, tint: "n" }, { start: -3, end: 1, tint: "n" }])), ["{o}n{e}", "{t}wo"])
  })

  test("shades of two tints that overlap: the words under both have both, once each, in the order they were laid", () => {
    const doc = docOf([text("one two three")])
    assert.deepEqual(shown(layText(doc, [], [], [{ start: 0, end: 7, tint: "note" }, { start: 4, end: 13, tint: "memo" }])), ["{one |note}{two|note,memo}{ three|memo}"])
    // two of one tint over the same words are one tint there
    assert.deepEqual(shown(layText(doc, [], [], [{ start: 0, end: 3, tint: "memo" }, { start: 0, end: 7, tint: "memo" }])), ["{one|memo}{ two|memo} three"])
  })

  test("a point that is not of the text is not there", () => {
    assert.deepEqual(shown(layText(docOf([text("one")]), [], [{ at: -1, value: "a" }, { at: 4, value: "b" }])), ["one"])
  })

  test("whatever points are laid, the text is the text, and every point within it is there once, where it was laid", () => {
    let seed = 7
    const rnd = (n: number) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n
    for (let i = 0; i < 2000; i++) {
      const doc = docOf(...Array.from({ length: 1 + rnd(3) }, () => Array.from({ length: rnd(3) }, () => text("가나다 라".slice(0, 1 + rnd(5)), rnd(3) ? undefined : EM))))
      const whole = docText(doc)
      const points = Array.from({ length: rnd(5) }, (_, k) => ({ at: rnd(whole.length + 3) - 1, value: k }))
      const laid = layText(doc, rnd(2) ? [{ start: rnd(whole.length + 1), end: rnd(whole.length + 1), value: "m" }] : [], points)
      let at = 0
      const found = new Map<number, number[]>()
      laid.forEach((runs, b) => {
        if (b) at += 1
        for (const run of runs) {
          if ("points" in run) found.set(at, [...(found.get(at) ?? []), ...run.points])
          else at += run.pieces.map((p) => p.text).join("").length
        }
      })
      assert.equal(laid.map((runs) => runs.map((run) => ("points" in run ? "" : run.pieces.map((p) => p.text).join(""))).join("")).join("\n"), whole)
      const within = points.filter((p) => p.at >= 0 && p.at <= whole.length)
      assert.deepEqual([...found.values()].flat().sort(), within.map((p) => p.value).sort())
      for (const [place, values] of found) for (const v of values) assert.equal(points.find((p) => p.value === v)!.at, place)
    }
  })
})
