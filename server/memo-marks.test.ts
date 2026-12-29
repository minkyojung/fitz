// A chapter's memos as they are shaded and listed: each on the words it was put at, as they are now in its side's text,
// or on none once they are gone (docs/understanding.md §2.2) — never by a character more or less of the text.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { makeAnchor } from "../shared/anchor.ts"
import { memosOf, memosOver } from "../shared/memo-marks.ts"
import type { Doc, Memo } from "../shared/protocol.ts"

const doc = (...paragraphs: string[]): Doc => ({ type: "doc", content: paragraphs.map((text) => ({ type: "paragraph" as const, content: text ? [{ type: "text" as const, text }] : [] })) })
let ids = 0
/** A memo on paragraph `segmentId`, at `words` found in `text` on `side`, or (no words) on the paragraph alone. */
function memo(segmentId: number, side: Memo["side"], placed?: { text: string; words: string }): Memo {
  const at = placed ? placed.text.indexOf(placed.words) : -1
  return { id: ++ids, segmentId, side, anchor: placed ? makeAnchor(placed.text, at, at + placed.words.length) : null, body: "메모", kind: "meaning", external: true, done: false, author: "translator", createdAt: "2026-12-10 00:00:00" }
}

describe("a chapter's memos, as shaded and listed", () => {
  test("each is on its words as they are now, in its side's text; listed source first, then the translation, each by where it is", () => {
    const source = "Henry was back in Puerto Limón. Soon after that, he was dead."
    const target = "새 말. 헨리는 푸에르토리몬에 돌아와 있었다."
    const late = memo(1, "source", { text: source, words: "he was dead" })
    const early = memo(1, "source", { text: source, words: "Puerto Limón" })
    // placed when the translation was shorter: found where its words are now
    const moved = memo(1, "target", { text: "헨리는 푸에르토리몬에 돌아와 있었다.", words: "돌아와" })
    const laid = memosOf([{ id: 1, source: doc(source), target: doc(target) }], [moved, late, early]).get(1)!
    assert.deepEqual(laid.memos.map((m) => [m.memo.id, m.at && [m.at.start, m.at.end]]), [
      [early.id, [18, 30]],
      [late.id, [49, 60]],
      [moved.id, [target.indexOf("돌아와"), target.indexOf("돌아와") + 3]],
    ])
    assert.deepEqual(laid.source, [{ start: 18, end: 30, tint: "memo" }, { start: 49, end: 60, tint: "memo" }])
    assert.deepEqual(laid.target, [{ start: target.indexOf("돌아와"), end: target.indexOf("돌아와") + 3, tint: "memo" }])
  })

  test("one whose words are gone, one on the paragraph alone, and one on a translation not there are listed, after those found, on no words", () => {
    const text = "가나다 라마바"
    const found = memo(1, "target", { text, words: "라마바" })
    const gone = memo(1, "target", { text: "없는 말", words: "없는" })
    const alone = memo(1, "source")
    const laid = memosOf([{ id: 1, source: doc("abc"), target: doc(text) }, { id: 2, source: doc("def"), target: null }], [gone, found, alone, memo(2, "target", { text, words: "가나다" })])
    assert.deepEqual(laid.get(1)!.memos.map((m) => [m.memo.id, m.at !== null, m.gone]), [[found.id, true, false], [alone.id, false, false], [gone.id, false, true]])
    assert.deepEqual(laid.get(1)!.target, [{ start: 4, end: 7, tint: "memo" }])
    assert.deepEqual(laid.get(2)!.memos.map((m) => [m.at, m.gone]), [[null, true]])
    assert.deepEqual(laid.get(2)!.target, [])
  })

  test("a paragraph with no memos has none; a memo of a paragraph not given is not there", () => {
    const laid = memosOf([{ id: 1, source: doc("abc"), target: null }], [memo(9, "source", { text: "abc", words: "b" })])
    assert.deepEqual(laid.get(1), { memos: [], source: [], target: [] })
    assert.equal(laid.get(9), undefined)
  })

  test("the memos a press on some words opens: those of that side over any of them, as listed; none of the other side's, nor one on no words", () => {
    const source = "When he arrived in America in 1891"
    const wide = memo(1, "source", { text: source, words: "arrived in America" })
    const inside = memo(1, "source", { text: source, words: "America" })
    const other = memo(1, "target", { text: "미국에 도착했을 때", words: "미국에" })
    const laid = memosOf([{ id: 1, source: doc(source), target: doc("미국에 도착했을 때") }], [inside, other, wide, memo(1, "source")]).get(1)!
    const over = (start: number, end: number) => memosOver(laid.memos, "source", { start, end }).map((m) => m.memo.id)
    const at = source.indexOf("America")
    assert.deepEqual(over(at, at + 7), [wide.id, inside.id])
    assert.deepEqual(over(source.indexOf("arrived"), at), [wide.id])
    // the words around them, touching and not over
    assert.deepEqual(over(0, source.indexOf("arrived")), [])
    assert.deepEqual(over(at + 7, source.length), [])
    assert.deepEqual(memosOver(laid.memos, "target", { start: 0, end: 3 }).map((m) => m.memo.id), [other.id])
  })
})
