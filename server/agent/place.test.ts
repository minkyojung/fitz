// Where the translator is, as Claude is told it with their message: checked against the book, the rest left out. On
// the invented book: one chapter, ¶1–¶5, ¶1 and ¶2 translated.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { PLACE_WORDS, Place } from "../../shared/live-protocol.ts"
import { openBook, type BookReader } from "../book.ts"
import { fixtureBook } from "./fixture-book.ts"
import { describePlace } from "./place.ts"

describe("where the translator is, as Claude is told it", () => {
  let dir: string
  let book: BookReader
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "fitz-place-"))
    const path = await fixtureBook(join(dir, "book.db"))
    // a second chapter, with a paragraph of its own
    const db = new DatabaseSync(path)
    db.exec("INSERT INTO chapter(id, book_id, idx, title, start_page) VALUES (2, 1, 1, '2: The Scales', 2)")
    db.exec(`INSERT INTO segment(id, chapter_id, idx, kind, page_start, page_end, source_doc, source_text, ocr_text, status) VALUES (6, 2, 0, 'paragraph', 2, 2, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"The scales were old."}]}]}', 'The scales were old.', 'The scales were old.', 'untranslated')`)
    db.close()
    book = openBook(path)
  })
  after(() => {
    book?.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const place = (more: Partial<Place> = {}): Place => ({ chapterId: 1, onScreen: null, at: null, ...more })

  test("the chapter, the paragraphs on screen, and the paragraph they are in — saying when it has no translation yet", () => {
    assert.equal(
      describePlace(book, place({ onScreen: [2, 4], at: { segmentId: 3, side: "target", words: null } })),
      "The translator is in the chapter “1: The Harbor” (chapterId 1), with ¶2–¶4 on screen.\nThey are at ¶3, in its translation, which is empty so far.",
    )
    assert.equal(describePlace(book, place({ at: { segmentId: 2, side: "target", words: null } })), "The translator is in the chapter “1: The Harbor” (chapterId 1).\nThey are at ¶2, in its translation.")
    assert.equal(describePlace(book, place({ at: { segmentId: 3, side: "source", words: null } })), "The translator is in the chapter “1: The Harbor” (chapterId 1).\nThey are at ¶3, in its source.")
  })

  test("one paragraph on screen is named once; the range is in the chapter's order, however it came", () => {
    assert.equal(describePlace(book, place({ onScreen: [3, 3] })), "The translator is in the chapter “1: The Harbor” (chapterId 1), with ¶3 on screen.")
    assert.equal(describePlace(book, place({ onScreen: [4, 2] })), "The translator is in the chapter “1: The Harbor” (chapterId 1), with ¶2–¶4 on screen.")
  })

  test("the words they chose, where the paragraph's side has them", () => {
    assert.equal(
      describePlace(book, place({ at: { segmentId: 5, side: "source", words: "the inspector finally came" } })),
      "The translator is in the chapter “1: The Harbor” (chapterId 1).\nThey chose these words in ¶5's source: “the inspector finally came”",
    )
    assert.equal(describePlace(book, place({ at: { segmentId: 2, side: "target", words: "등불" } })), "The translator is in the chapter “1: The Harbor” (chapterId 1).\nThey chose these words in ¶2's translation: “등불”")
  })

  test("words the side does not have are left out, and the paragraph is still said", () => {
    // not in ¶5, in ¶5's translation (it has none), nor in ¶2's source (they are its translation's)
    assert.equal(describePlace(book, place({ at: { segmentId: 5, side: "source", words: "a whale" } })), "The translator is in the chapter “1: The Harbor” (chapterId 1).\nThey are at ¶5, in its source.")
    assert.equal(describePlace(book, place({ at: { segmentId: 5, side: "target", words: "inspector" } })), "The translator is in the chapter “1: The Harbor” (chapterId 1).\nThey are at ¶5, in its translation, which is empty so far.")
    assert.equal(describePlace(book, place({ at: { segmentId: 2, side: "source", words: "등불" } })), "The translator is in the chapter “1: The Harbor” (chapterId 1).\nThey are at ¶2, in its source.")
  })

  test("a paragraph that is not in the chapter — another chapter's, or none at all — is left out", () => {
    const chapterOnly = "The translator is in the chapter “1: The Harbor” (chapterId 1)."
    assert.equal(describePlace(book, place({ onScreen: [2, 6], at: { segmentId: 6, side: "source", words: "The scales" } })), chapterOnly)
    assert.equal(describePlace(book, place({ onScreen: [99, 3], at: { segmentId: 99, side: "target", words: null } })), chapterOnly)
  })

  test("a chapter the book does not have: nothing is said", () => {
    assert.equal(describePlace(book, place({ chapterId: 99, onScreen: [2, 4], at: { segmentId: 3, side: "target", words: null } })), null)
  })

  test("what the page may send: ids, a side, and some words or none", () => {
    assert.ok(Place.safeParse(place({ onScreen: [1, 5], at: { segmentId: 3, side: "source", words: "x".repeat(PLACE_WORDS) } })).success)
    assert.ok(!Place.safeParse(place({ at: { segmentId: 3, side: "source", words: "x".repeat(PLACE_WORDS + 1) } })).success, "too many words")
    assert.ok(!Place.safeParse(place({ at: { segmentId: 3, side: "source", words: "" } })).success, "no words is null, not empty")
    assert.ok(!Place.safeParse(place({ at: { segmentId: 3, side: "page" as never, words: null } })).success, "no other side")
    assert.ok(!Place.safeParse({ ...place(), text: "the paragraph" }).success, "nothing more")
  })
})
