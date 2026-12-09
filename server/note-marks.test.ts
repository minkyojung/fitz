// A chapter's notes as the marks to draw in its translations: where each is now, what it is called (a number for an
// author's, a star for the translator's), and which are not placed — never by a character more or less of the text.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { makeAnchor } from "../shared/anchor.ts"
import { notesOf } from "../shared/note-marks.ts"
import type { Doc, Note } from "../shared/protocol.ts"

const doc = (...paragraphs: string[]): Doc => ({ type: "doc", content: paragraphs.map((text) => ({ type: "paragraph" as const, content: text ? [{ type: "text" as const, text }] : [] })) })
let ids = 0
/** A note on paragraph `segmentId`: placed at `words` (found in `text`), or not placed. */
function note(segmentId: number, kind: Note["kind"], placed?: { text: string; words: string; from?: number }, source = 0): Note {
  const at = placed ? placed.text.indexOf(placed.words, placed.from ?? 0) : -1
  return {
    id: ++ids,
    segmentId,
    kind,
    sourceAnchor: kind === "author" ? makeAnchor("x".repeat(200), source, source + 1) : null,
    targetAnchor: placed ? makeAnchor(placed.text, at, at + placed.words.length) : null,
    bodySource: kind === "author" ? "the book's note" : null,
    body: null,
    linked: true,
    page: null,
    quote: null,
  }
}
const labels = (laid: ReturnType<typeof notesOf>, segmentId: number) => laid.get(segmentId)?.notes.map((n) => `${n.label}${n.at === null ? "?" : `@${n.at}`}`) ?? []

describe("a chapter's notes, as marks in its translations", () => {
  test("an author's note is numbered in the order the translation is read, across the chapter; a translator's is a star", () => {
    const one = "가나다 라마바 사아자"
    const two = "차카타 파하"
    const a = note(1, "author", { text: one, words: "사아자" })
    const b = note(1, "author", { text: one, words: "가나다" })
    const t = note(1, "translator", { text: one, words: "라마바" })
    const c = note(2, "author", { text: two, words: "파하" })
    const laid = notesOf([{ id: 1, target: doc(one) }, { id: 2, target: doc(two) }], [a, t, c, b])
    assert.deepEqual(labels(laid, 1), ["1@3", "*@7", "2@11"])
    assert.deepEqual(labels(laid, 2), ["3@6"])
    // each mark is laid at the end of its words
    assert.deepEqual(laid.get(1)!.points.map((p) => [p.at, p.value.label, p.value.pending]), [[3, "1", false], [7, "*", false], [11, "2", false]])
  })

  test("a translation changed since a note was placed: the note is where its words are now", () => {
    const was = "가나다 라마바"
    const placed = note(1, "author", { text: was, words: "라마바" })
    const now = "새 문장. 가나다 라마바"
    assert.deepEqual(labels(notesOf([{ id: 1, target: doc(now) }], [placed]), 1), [`1@${now.length}`])
  })

  test("a note whose words are gone, and an author's not placed, are at the end of a translated paragraph, pending, after those placed", () => {
    const text = "가나다 라마바"
    const lost = note(1, "author", { text: "없는 말", words: "없는" })
    const unplaced = note(1, "author", undefined, 5)
    const earlier = note(1, "author", undefined, 2)
    const placed = note(1, "author", { text, words: "가나다" })
    const gone = note(1, "translator", { text: "지워진 역주 자리", words: "역주" })
    const laid = notesOf([{ id: 1, target: doc(text) }], [lost, unplaced, earlier, placed, gone])
    // the unplaced in the order of the source; one lost goes with them, by where its source is (0 here)
    assert.deepEqual(labels(laid, 1), ["1@3", "2?", "3?", "4?", "*?"])
    assert.deepEqual(laid.get(1)!.notes.map((n) => n.lost), [false, true, false, false, true])
    const atEnd = laid.get(1)!.points.filter((p) => p.at === text.length)
    assert.deepEqual(atEnd.map((p) => [p.value.label, p.value.pending]), [["2", true], ["3", true], ["4", true], ["*", true]])
  })

  test("an untranslated paragraph has no marks; its author's notes are numbered all the same, in the order of the source", () => {
    const laid = notesOf([{ id: 1, target: null }, { id: 2, target: doc("가나다") }], [note(1, "author", undefined, 9), note(1, "author", undefined, 3), note(2, "author", { text: "가나다", words: "나" })])
    assert.deepEqual(labels(laid, 1), ["1?", "2?"])
    assert.deepEqual(laid.get(1)!.points, [])
    assert.deepEqual(labels(laid, 2), ["3@2"])
  })

  test("two notes on the same words are two marks at one place; a paragraph of several blocks counts its breaks", () => {
    const text = "첫 단락\n둘째 단락"
    const laid = notesOf([{ id: 1, target: doc("첫 단락", "둘째 단락") }], [note(1, "author", { text, words: "둘째" }), note(1, "translator", { text, words: "둘째" })])
    assert.deepEqual(laid.get(1)!.points.map((p) => [p.at, p.value.label]), [[7, "1"], [7, "*"]])
  })

  test("a paragraph with no notes, and a note of a paragraph not given, are not there", () => {
    const laid = notesOf([{ id: 1, target: doc("가나다") }], [note(9, "author", { text: "가나다", words: "가" })])
    assert.deepEqual(laid.get(1), { notes: [], points: [], sourcePlaces: [], targetPlaces: [] })
    assert.equal(laid.get(9), undefined)
  })

  test("in the translation, a note placed is on the words it was placed at, as they are now; one not placed, or lost, is on none", () => {
    const text = "가나다 라마바 사아자"
    const placed = note(1, "author", { text, words: "라마바" })
    const star = note(1, "translator", { text, words: "가나다" })
    const unplaced = note(1, "author")
    const laid = notesOf([{ id: 1, target: doc(`새 말. ${text}`) }], [placed, star, unplaced])
    assert.deepEqual(laid.get(1)!.targetPlaces.map((p) => [p.start, p.end, p.value.label]), [[5, 8, "*"], [9, 12, "1"]])
  })

  test("in the source, an author's note is where the book has it: the words its notes quote, under the number it has in the translation", () => {
    const source = "He sent for John. When John died, he continued alone. This made him a hero in Costa Rica, a man."
    const quoted = "This made him a hero in Costa Rica"
    const from = source.indexOf(quoted)
    const author = (words: string, at = source.indexOf(words)): Note => ({ ...note(1, "author"), sourceAnchor: makeAnchor(source, at, at + words.length) })
    const hero = author(quoted)
    const john = author("He sent for John")
    const translator = note(1, "translator", { text: "그는 영웅이 되었다", words: "영웅" })
    // not placed in the translation: numbered in the order of the source all the same, and marked there
    const laid = notesOf([{ id: 1, source: doc(source), target: doc("그는 영웅이 되었다") }], [hero, john, translator])
    assert.deepEqual(laid.get(1)!.sourcePlaces.map((s) => [s.start, s.end, s.value.label, s.value.id]), [
      [0, 16, "1", john.id],
      [from, from + quoted.length, "2", hero.id],
    ])
    // the same numbers as in the translation, where the translator's star is and the source has none
    assert.deepEqual(labels(laid, 1), ["*@5", "1?", "2?"])
    // the source changed since, the words moved: found where they are; gone: not marked
    const moved = notesOf([{ id: 1, source: doc(`A new sentence. ${source}`), target: null }], [hero])
    assert.deepEqual(moved.get(1)!.sourcePlaces.map((s) => s.end), [16 + from + quoted.length])
    const gone = notesOf([{ id: 1, source: doc("He sent for John."), target: null }], [hero])
    assert.deepEqual(gone.get(1)!.sourcePlaces, [])
  })
})
