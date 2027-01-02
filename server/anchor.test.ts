// Where a quote is in a text that may have changed since it was quoted. The algorithm is the prototype's
// (its server/anchor.mjs); what is stored follows docs/data-contract.md §4.
import assert from "node:assert/strict"
import { DatabaseSync } from "node:sqlite"
import { describe, test } from "node:test"

import { locateAnchor, makeAnchor } from "../shared/anchor.ts"
import { COPY, ofTheRealBook } from "./testing.ts"

const TEXT = "항구는 마을보다 먼저 깨어났다. 항구는 조용했다."

describe("text anchors", () => {
  test("an anchor is the words, up to 32 characters on each side, and where they were", () => {
    assert.deepEqual(makeAnchor(TEXT, 4, 6), { exact: "마을", prefix: "항구는 ", suffix: "보다 먼저 깨어났다. 항구는 조용했다.", start: 4, end: 6 })
    const long = "가".repeat(50) + "나" + "다".repeat(50)
    const anchor = makeAnchor(long, 50, 51)
    assert.deepEqual([anchor.prefix, anchor.suffix], ["가".repeat(32), "다".repeat(32)])
    assert.equal(makeAnchor(long, 5, 6).prefix, "가".repeat(5), "what there is, near the start of a long text")
    assert.deepEqual(makeAnchor("가나", 0, 2), { exact: "가나", prefix: "", suffix: "", start: 0, end: 2 })
  })

  test("words where they were are found there; moved, they are found by the words", () => {
    const anchor = makeAnchor(TEXT, 4, 6)
    assert.deepEqual(locateAnchor(TEXT, anchor), { start: 4, end: 6 })
    assert.deepEqual(locateAnchor(`그날 ${TEXT}`, anchor), { start: 7, end: 9 })
  })

  test("said more than once, the one whose surroundings are most alike is meant; alike, the nearest to where it was", () => {
    const second = makeAnchor(TEXT, 18, 20)
    assert.equal(second.exact, "항구")
    assert.deepEqual(locateAnchor(`아침. ${TEXT}`, second), { start: 22, end: 24 })
    // what is before them tells, when what is after does not
    const twice = "첫 배가 왔다. 둘째 배가 왔다."
    const boat = makeAnchor(twice, 12, 13)
    assert.equal(boat.exact, "배")
    assert.deepEqual(locateAnchor(`아주 긴 앞글이 생겼다. 그리고 ${twice} 첫 배가 왔다.`, boat), { start: 30, end: 31 })
    // and where they were tells before anything else
    assert.deepEqual(locateAnchor("배가 배가", { exact: "배", prefix: "", suffix: "가 배가", start: 3, end: 4 }), { start: 3, end: 4 })
    const bare = { exact: "항구", prefix: "", suffix: "", start: 20, end: 22 }
    assert.deepEqual(locateAnchor(TEXT, bare), { start: 18, end: 20 })
    assert.deepEqual(locateAnchor(TEXT, { ...bare, start: 2, end: 4 }), { start: 0, end: 2 })
  })

  test("words that are not there any more are not found: nothing is guessed", () => {
    const anchor = makeAnchor(TEXT, 4, 6)
    assert.equal(locateAnchor("항구는 도시보다 먼저 깨어났다.", anchor), null)
    assert.equal(locateAnchor("", anchor), null)
    assert.equal(locateAnchor(TEXT, { exact: "", prefix: "", suffix: "", start: 0, end: 0 }), null)
  })

  test("every anchor of the copy is found as the data contract counted: the source's all where they were, the translation's but one", ofTheRealBook, () => {
    const db = new DatabaseSync(COPY, { readOnly: true })
    try {
      const of = (side: "src" | "tgt", text: string) =>
        db.prepare(`SELECT n.${side}_exact exact, n.${side}_prefix prefix, n.${side}_suffix suffix, n.${side}_start "start", n.${side}_end "end", s.${text} text FROM note n JOIN segment s ON s.id = n.segment_id WHERE n.${side}_exact IS NOT NULL`)
          .all().map((r) => ({ text: String(r.text ?? ""), anchor: { exact: String(r.exact), prefix: String(r.prefix), suffix: String(r.suffix), start: Number(r.start), end: Number(r.end) } }))
      const source = of("src", "source_text")
      assert.ok(source.length > 100)
      for (const { text, anchor } of source) assert.deepEqual(locateAnchor(text, anchor), { start: anchor.start, end: anchor.end })
      const target = of("tgt", "target_text")
      const found = target.map(({ text, anchor }) => ({ text, anchor, at: locateAnchor(text, anchor) }))
      assert.equal(found.filter((f) => f.at === null).length, found.filter((f) => !f.text.includes(f.anchor.exact)).length, "lost only where the words are not there")
      for (const { text, anchor, at } of found) if (at) assert.equal(text.slice(at.start, at.end), anchor.exact)
    } finally {
      db.close()
    }
  })
})
