// The demo book (scripts/demo-book.ts): made from demo/, it opens as any book does and holds what the video's scenes
// need (docs/demo.md §3) — and it is never made where the real book lives, nor over another book.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, test } from "node:test"

import { DEMO, DEMO_GLOSSARY, makeDemoBook, refusal, unmark } from "../scripts/demo-book.ts"
import { missingForms, termPattern } from "../shared/glossary-rule.ts"
import type { Note, Segment } from "../shared/protocol.ts"
import { openBook, type BookReader } from "./book.ts"
import { newBook } from "./testing.ts"

describe("the demo book", () => {
  let dir: string
  let book: BookReader
  let segments: Segment[]
  let notes: Note[]
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "fitz-demo-book-"))
    // made twice: the second takes the first one's place
    await makeDemoBook(join(dir, "demo"))
    await makeDemoBook(join(dir, "demo"))
    book = openBook(join(dir, "demo", "book.db"))
    const chapters = book.listChapters()
    segments = chapters.flatMap((c) => book.listSegments(c.id))
    notes = chapters.flatMap((c) => book.listNotes(c.id))
  })
  after(() => {
    book?.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const live = () => {
    const paragraph = DEMO.chapters.flatMap((c) => c.paragraphs).find((p) => p.typedInVideo)!
    const [segment, ...more] = segments.filter((s) => s.sourceText === unmark(paragraph.text).text)
    assert.ok(segment && !more.length)
    return { paragraph, segment }
  }

  test("two chapters as the book titles them, of 55 and 27 paragraphs, each paragraph's text as its document has it", () => {
    assert.deepEqual(book.getBook(), { id: 1, title: "The History of the Standard Oil Company", author: "Ida M. Tarbell" })
    const chapters = book.listChapters()
    assert.deepEqual(chapters.map((c) => [c.title, c.startPage, c.segmentCount, c.translatedCount]), [
      ["1: The Birth of an Industry", 3, 55, 11],
      ["2: The Rise of the Standard Oil Company", 38, 27, 0],
    ])
    const pages = new Set(book.listPages().map((p) => p.pageNo))
    const text = (doc: NonNullable<Segment["targetDoc"]>) => doc.content.map((p) => (p.content ?? []).map((t) => t.text).join("")).join("\n")
    for (const s of segments) {
      assert.equal(text(s.sourceDoc), s.sourceText, `¶${s.id}'s source`)
      assert.equal(s.ocrText, s.sourceText, `¶${s.id} is not marked as edited since the OCR`)
      if (s.targetDoc) assert.equal(text(s.targetDoc), s.targetText, `¶${s.id}'s translation`)
      assert.ok(s.pageStart <= s.pageEnd && pages.has(s.pageStart) && pages.has(s.pageEnd), `¶${s.id}'s pages`)
      assert.doesNotMatch(s.sourceText, /_|\[\d+\]/, `¶${s.id} keeps no markup of demo/`)
    }
    // italics are kept as the book prints them
    assert.ok(segments.some((s) => s.sourceDoc.content[0]!.content!.some((t) => t.text === "sang froid" && t.marks?.[0]?.type === "italic")))
  })

  test("every author's note is on the words just before its marker in the book, found in its paragraph at its stored offsets", () => {
    const marked = DEMO.chapters.flatMap((c) => c.paragraphs.map((p) => p.text))
    assert.equal(notes.length, 8)
    for (const note of notes) {
      assert.equal(note.kind, "author")
      const a = note.sourceAnchor!
      const source = segments.find((s) => s.id === note.segmentId)!.sourceText
      assert.equal(source.slice(a.start, a.end), a.exact, `note ${note.id}`)
      assert.equal(source.slice(Math.max(0, a.start - 32), a.start), a.prefix)
      assert.equal(source.slice(a.end, a.end + 32), a.suffix)
      assert.ok(marked.some((text) => text.includes(`${a.exact}[${note.id}]`)), `note ${note.id} ends where its marker was`)
      assert.ok(note.linked && note.bodySource)
    }
  })

  test("one note is placed in its paragraph's translation, on the words that say the same, and translated; no other", () => {
    const placed = notes.filter((n) => n.targetAnchor)
    assert.equal(placed.length, 1)
    const [note] = placed
    const a = note!.targetAnchor!
    const translation = segments.find((s) => s.id === note!.segmentId)!.targetText!
    assert.equal(translation.slice(a.start, a.end), a.exact)
    assert.equal(a.exact, "모든 화학 공정 가운데서도 가장 단순한 축에 듭니다.”")
    assert.equal(note!.sourceAnchor!.exact, "the most simple of all chemical processes.”")
    assert.ok(note!.body)
    assert.ok(notes.filter((n) => n !== note).every((n) => n.body === null))
  })

  test("each glossary term occurs in the source, and every translation uses the glossary's forms", () => {
    const terms = book.glossaryInBook()
    assert.equal(terms.length, DEMO_GLOSSARY.length)
    assert.ok(terms.length >= 6 && terms.length <= 10)
    for (const t of terms) assert.ok(t.mentions > 0, `${t.term} is in the source`)
    const translated = segments.filter((s) => s.targetText)
    assert.ok(terms.some((t) => translated.some((s) => termPattern(t.term).test(s.sourceText))), "a term is in a translated paragraph")
    for (const s of translated) {
      const inSource = book.listGlossary().filter((t) => termPattern(t.term).test(s.sourceText))
      assert.deepEqual(missingForms(inSource, s.targetText!).map((t) => t.term), [], `¶${s.id}`)
    }
    // the paragraph typed in the video has terms to underline, and its Korean in demo/ has their forms
    const { paragraph, segment } = live()
    const inLive = book.listGlossary().filter((t) => termPattern(t.term).test(segment.sourceText))
    assert.ok(inLive.length >= 2)
    assert.deepEqual(missingForms(inLive, paragraph.typedInVideo!), [])
  })

  test("the memos read back with their kinds, on translated paragraphs, at their words: one done, one for the translator alone", () => {
    const memos = book.listChapters().flatMap((c) => book.listMemos(c.id))
    assert.deepEqual(memos.map((m) => m.kind).sort(), ["fact", "meaning", "wording"])
    assert.ok(memos.some((m) => m.done) && memos.some((m) => !m.external))
    for (const m of memos) {
      const s = segments.find((x) => x.id === m.segmentId)!
      assert.ok(s.targetText, `memo ${m.id} is on a translated paragraph`)
      const text = m.side === "source" ? s.sourceText : s.targetText
      assert.equal(text.slice(m.anchor!.start, m.anchor!.end), m.anchor!.exact, `memo ${m.id}`)
      assert.ok(m.body.trim())
    }
  })

  test("the paragraph typed in the video is not translated in the book, follows the translated ones, and its note is to be placed", () => {
    const { segment } = live()
    assert.deepEqual([segment.targetText, segment.targetDoc, segment.status], [null, null, "untranslated"])
    const chapter = segments.filter((s) => s.chapterId === segment.chapterId)
    assert.ok(chapter.slice(0, segment.idx).every((s) => s.targetText), "every paragraph before it is translated")
    assert.equal(chapter[segment.idx + 1]?.targetText, null, "and the one after it is not")
    const own = notes.filter((n) => n.segmentId === segment.id)
    assert.deepEqual(own.map((n) => [n.sourceAnchor!.exact, n.targetAnchor]), [["a spring pole.", null]])
  })

  test("it is never made in a dev-data folder or ~/.fitz, however the path is written or linked, nor over another book", async () => {
    const home = join(dir, "home")
    mkdirSync(join(home, ".fitz"), { recursive: true })
    for (const path of [join(dir, "dev-data"), join(dir, "dev-data", "out", "new"), join(dir, "x", "Dev-Data", "y"), join(home, ".fitz"), join(home, ".fitz", "book"), join(home, ".FITZ", "book")])
      assert.ok(refusal(path, home), path)
    mkdirSync(join(dir, "dev-data"))
    symlinkSync(join(dir, "dev-data"), join(dir, "looks-fine"))
    symlinkSync(join(home, ".fitz"), join(dir, "also-fine"))
    assert.ok(refusal(join(dir, "looks-fine", "demo"), home))
    assert.ok(refusal(join(dir, "also-fine"), home))
    assert.equal(refusal(join(dir, "demo"), home), null)
    await assert.rejects(makeDemoBook(join(dir, "dev-data", "demo")), /dev-data/)

    // a book that is not the demo's is left as it is
    mkdirSync(join(dir, "other"))
    await newBook(join(dir, "other", "book.db"))
    await assert.rejects(makeDemoBook(join(dir, "other")), /not a demo book/)
    const other = openBook(join(dir, "other", "book.db"))
    assert.equal(other.getBook().title, "A Book")
    other.close()
  })
})
