// A proposal laid on a text changed since (shared/merge-text.ts): where the two changed different words both stand, where
// they meet it is the translator's; a text that is none, or marks, are not merged.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { mergeDocs, mergeTexts } from "../shared/merge-text.ts"
import type { Doc } from "../shared/protocol.ts"

const doc = (...paragraphs: (string | [string, string][])[]): Doc => ({
  type: "doc",
  content: paragraphs.map((p) => ({ type: "paragraph", content: typeof p === "string" ? (p ? [{ type: "text", text: p }] : []) : p.map(([text, mark]) => (mark ? { type: "text", text, marks: [{ type: mark }] } : { type: "text", text })) })),
})

describe("a proposal laid on a text changed since", () => {
  const BEFORE = "감독관이 왔다."
  const AFTER = "감찰관이 왔다."

  test("unchanged since, it is taken as it was proposed", () => {
    assert.deepEqual(mergeTexts(BEFORE, AFTER, BEFORE), { kind: "clean" })
    assert.deepEqual(mergeTexts(null, AFTER, null), { kind: "clean" })
  })

  test("changed in other words, both stand, wherever the words are", () => {
    assert.deepEqual(mergeTexts(BEFORE, AFTER, "감독관이 문 앞에 왔다."), { kind: "merged", value: "감찰관이 문 앞에 왔다." })
    assert.deepEqual(mergeTexts(BEFORE, "감독관이 도착했다.", "감독관이 문 앞에 왔다."), { kind: "merged", value: "감독관이 문 앞에 도착했다." })
    assert.deepEqual(mergeTexts("그는 늦게 왔다. 비가 왔다.", "그는 늦게 왔다. 눈이 왔다.", "그가 늦게 왔다. 비가 왔다."), { kind: "merged", value: "그가 늦게 왔다. 눈이 왔다." })
    // words taken out on one side, put in on the other
    assert.deepEqual(mergeTexts("밤이 아주 깊었다.", "밤이 깊었다.", "밤이 아주 깊었다. 조용했다."), { kind: "merged", value: "밤이 깊었다. 조용했다." })
    // the same change made since is made once; one that is all there already leaves the text as it is
    assert.deepEqual(mergeTexts(BEFORE, AFTER, AFTER), { kind: "merged", value: AFTER })
    assert.deepEqual(mergeTexts("감독관이 와서 앉았다.", "감찰관이 와서 섰다.", "감찰관이 와서 앉았다."), { kind: "merged", value: "감찰관이 와서 섰다." })
  })

  test("changed in the same words, or words put in at one place by both, it is the translator's", () => {
    assert.deepEqual(mergeTexts(BEFORE, AFTER, "검사관이 왔다."), { kind: "conflict" })
    assert.deepEqual(mergeTexts(BEFORE, "그 감독관이 왔다.", "한 감독관이 왔다."), { kind: "conflict" })
    // a word put in where the other replaced words around it
    assert.deepEqual(mergeTexts("밤이 왔다.", "밤이 조용히 왔다.", "어둠이 내렸다."), { kind: "conflict" })
    // a run of words changed, part of which was changed since, even the same way: which of the run stands is not known
    assert.deepEqual(mergeTexts(BEFORE, "감찰관이 도착했다.", "감찰관이 왔다."), { kind: "conflict" })
  })

  test("a proposal over no text, or a text taken away since, has nothing to be laid on", () => {
    assert.deepEqual(mergeTexts(null, AFTER, BEFORE), { kind: "conflict" })
    assert.deepEqual(mergeTexts(BEFORE, AFTER, null), { kind: "conflict" })
    assert.deepEqual(mergeDocs(null, doc(AFTER), doc(BEFORE)), { kind: "conflict" })
    assert.deepEqual(mergeDocs(null, doc(AFTER), null), { kind: "clean" })
  })

  test("a translation is merged as its text, a paragraph a line; with marks in any of the three it is not merged", () => {
    assert.deepEqual(mergeDocs(doc(BEFORE, "둘째."), doc(AFTER, "둘째."), doc(BEFORE, "둘째 문단.")), { kind: "merged", value: doc(AFTER, "둘째 문단.") })
    assert.deepEqual(mergeDocs(doc(BEFORE), doc(AFTER), doc(BEFORE)), { kind: "clean" })
    // the same words cut in other pieces are the same text
    assert.deepEqual(mergeDocs(doc(BEFORE), doc(AFTER), doc([["감독관이 ", ""], ["왔다.", ""]])), { kind: "clean" })
    const italic = doc([["감독관이 ", ""], ["Le Monde", "italic"], ["를 읽었다.", ""]])
    assert.deepEqual(mergeDocs(italic, doc("감찰관이 Le Monde를 읽었다."), italic), { kind: "clean" })
    assert.deepEqual(mergeDocs(italic, doc("감찰관이 Le Monde를 읽었다."), doc([["감독관이 ", ""], ["Le Monde", "italic"], ["를 다 읽었다.", ""]])), { kind: "conflict" })
    // marks put on since, the words the same: not taken over them
    assert.deepEqual(mergeDocs(doc("감독관이 Le Monde를 읽었다."), doc("감찰관이 Le Monde를 읽었다."), italic), { kind: "conflict" })
  })
})
