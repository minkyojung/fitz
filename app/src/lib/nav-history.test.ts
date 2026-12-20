// Going back and forward through where the translator has been in the window.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { View } from "@shared/protocol.ts"

import { HISTORY_MAX, canBack, canForward, historyOf, leave, replace, samePlace, step, visit } from "./nav-history.ts"

const chapter = (chapterId: number, segmentId: number | null = null, stage: View["stage"] = "translate"): View => ({ stage, chapterId, middle: "chapter", segmentId })
const glossary = (chapterId = 1): View => ({ stage: "translate", chapterId, middle: "glossary", segmentId: null })
const chat = (chapterId = 1): View => ({ stage: "translate", chapterId, middle: "chat", segmentId: null })
const places = (h: { entries: View[] }) => h.entries.map((v) => (v.middle === "chapter" ? `${v.stage[0]}${v.chapterId}` : v.middle))

describe("the places gone to", () => {
  test("each place after the one before; where the translator is, the last", () => {
    const h = visit(visit(visit(historyOf(chapter(1)), chapter(2)), glossary()), chat())
    assert.deepEqual(places(h), ["t1", "t2", "glossary", "chat"])
    assert.equal(h.at, 3)
  })

  test("the place the translator is at already is not another: it is brought up to date", () => {
    const h = visit(historyOf(chapter(1, 10)), chapter(1, 20))
    assert.deepEqual(h.entries, [chapter(1, 20)])
    // the glossary or the conversation, whatever chapter is behind them, is the one place
    assert.equal(visit(historyOf(glossary(1)), glossary(2)).entries.length, 1)
    // a chapter at the other stage is another place
    assert.equal(visit(historyOf(chapter(1)), chapter(1, null, "review")).entries.length, 2)
  })

  test("the same place, as going back is concerned", () => {
    assert.ok(samePlace(chapter(1, 5), chapter(1, 9)))
    assert.ok(!samePlace(chapter(1), chapter(2)))
    assert.ok(samePlace(chat(1), chat(4)))
    assert.ok(!samePlace(glossary(), chat()))
  })

  test("going somewhere after going back lets go of what was forward", () => {
    let h = visit(visit(historyOf(chapter(1)), chapter(2)), chapter(3))
    h = step(step(h, -1)!.history, -1)!.history
    h = visit(h, glossary())
    assert.deepEqual(places(h), ["t1", "glossary"])
    assert.ok(!canForward(h))
  })

  test("reading on into the next chapter is moving on, not going elsewhere: no place is added", () => {
    const h = replace(visit(historyOf(chapter(1)), chapter(2, 7, "review")), chapter(3, null, "review"))
    assert.deepEqual(places(h), ["t1", "r3"])
    // and back from it is back to where they were before
    assert.deepEqual(step(h, -1)!.view, chapter(1))
  })

  test("only the latest places are kept", () => {
    let h = historyOf(chapter(0))
    for (let i = 1; i <= HISTORY_MAX + 5; i++) h = visit(h, chapter(i))
    assert.equal(h.entries.length, HISTORY_MAX)
    assert.equal(h.entries[0]!.chapterId, 6)
    assert.equal(h.at, HISTORY_MAX - 1)
  })
})

describe("back and forward", () => {
  test("back to each place in turn, then forward again; nothing past either end", () => {
    let h = visit(visit(historyOf(chapter(1)), chapter(2)), glossary())
    assert.ok(canBack(h) && !canForward(h))
    assert.equal(step(h, 1), null)
    const back = step(h, -1)!
    assert.deepEqual(back.view, chapter(2))
    h = step(back.history, -1)!.history
    assert.ok(!canBack(h) && canForward(h))
    assert.equal(step(h, -1), null)
    assert.deepEqual(step(h, 1)!.view, chapter(2))
  })

  test("back to where in the place the translator was when they left it", () => {
    let h = visit(historyOf(chapter(1, 10)), chapter(2))
    // they read on in chapter 2, then went to the glossary
    h = visit(leave(h, 42), glossary())
    assert.deepEqual(step(h, -1)!.view, chapter(2, 42))
    // leaving where they already were changes nothing
    assert.equal(leave(h, null), h)
  })
})
