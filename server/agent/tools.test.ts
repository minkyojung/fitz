// What Claude can read of the book, on a copy of the real one. Only text leaves: nothing of the scan or the PDF.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { RequestError, openBook, type BookReader } from "../book.ts"
import { bookCopy } from "../testing.ts"
import { READ_BUDGET, bookOverview, readParagraphs } from "./tools.ts"

describe("what Claude reads of the book", () => {
  let dir: string
  let book: BookReader
  let sql: DatabaseSync
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "fitz-tools-"))
    const { path } = await bookCopy(dir, "migrated")
    book = openBook(path)
    sql = new DatabaseSync(path, { readOnly: true })
  })
  after(() => {
    book?.close()
    sql?.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const refused = (status: number) => (e: unknown) => e instanceof RequestError && e.status === status

  test("book gives the title, the author and the chapters with their counts", () => {
    const b = bookOverview(book)
    assert.deepEqual({ title: b.title, author: b.author }, { title: book.getBook().title, author: book.getBook().author })
    assert.equal(b.chapters.length, book.listChapters().length)
    assert.deepEqual(Object.keys(b.chapters[0]!).sort(), ["id", "idx", "paragraphs", "startPage", "title", "translated"])
    assert.equal(b.chapters.reduce((n, c) => n + c.paragraphs, 0), Number(sql.prepare("SELECT count(*) n FROM segment").get()?.n))
  })

  test("read gives paragraphs by id, in book order, with the version a write must name", () => {
    const rows = sql.prepare("SELECT id, source_text, target_text, status, version FROM segment ORDER BY chapter_id, idx LIMIT 3").all()
    const { segments, next } = readParagraphs(book, { ids: [Number(rows[2]!.id), Number(rows[0]!.id)] })
    assert.equal(next, undefined)
    assert.deepEqual(segments.map((s) => s.id), [rows[0]!.id, rows[2]!.id])
    assert.deepEqual({ sourceText: segments[0]!.sourceText, targetText: segments[0]!.targetText, status: segments[0]!.status, version: segments[0]!.version },
      { sourceText: rows[0]!.source_text, targetText: rows[0]!.target_text ?? "", status: rows[0]!.status, version: rows[0]!.version })
    assert.deepEqual(Object.keys(segments[0]!).sort(), ["chapterId", "id", "idx", "kind", "pageEnd", "pageStart", "sourceText", "status", "targetText", "version"])
  })

  test("read with one id and `around` gives its neighbours in the chapter", () => {
    const mid = sql.prepare("SELECT id, chapter_id, idx FROM segment WHERE idx = 5 ORDER BY chapter_id LIMIT 1").get()!
    const { segments } = readParagraphs(book, { ids: [Number(mid.id)], around: 2 })
    assert.deepEqual(segments.map((s) => s.idx), [3, 4, 5, 6, 7])
    assert.ok(segments.every((s) => s.chapterId === mid.chapter_id))
    const first = sql.prepare("SELECT id FROM segment WHERE chapter_id = ? AND idx = 0").get(Number(mid.chapter_id))!
    assert.deepEqual(readParagraphs(book, { ids: [Number(first.id)], around: 2 }).segments.map((s) => s.idx), [0, 1, 2], "the chapter's edge is the edge")
  })

  test("a long read stops within the budget and says how to go on; going on reads the rest, each paragraph once", () => {
    const long = sql.prepare("SELECT chapter_id id, count(*) n, sum(length(source_text) + ifnull(length(target_text), 0)) size FROM segment GROUP BY chapter_id ORDER BY size DESC LIMIT 1").get()!
    assert.ok(Number(long.size) > READ_BUDGET, "the copy has a chapter longer than one read")
    const seen: number[] = []
    let args: Parameters<typeof readParagraphs>[1] | undefined = { chapterId: Number(long.id) }
    let reads = 0
    while (args) {
      const part = readParagraphs(book, args)
      const size = part.segments.reduce((n, s) => n + s.sourceText.length + s.targetText.length, 0)
      assert.ok(size <= READ_BUDGET || part.segments.length === 1, `a read of ${size} characters`)
      seen.push(...part.segments.map((s) => s.id))
      args = part.next
      assert.ok(++reads < 100)
    }
    assert.ok(reads > 1)
    assert.deepEqual(seen, sql.prepare("SELECT id FROM segment WHERE chapter_id = ? ORDER BY idx").all(Number(long.id)).map((r) => r.id))
    // many ids: the rest is named by id
    const ids = seen.slice(0, 60)
    const part = readParagraphs(book, { ids })
    assert.ok(part.next && "ids" in part.next)
    assert.deepEqual([...part.segments.map((s) => s.id), ...(part.next as { ids: number[] }).ids], ids)
  })

  test("read refuses what it cannot answer, saying why", () => {
    assert.throws(() => readParagraphs(book, {}), refused(400))
    assert.throws(() => readParagraphs(book, { ids: [1], chapterId: 1 }), refused(400))
    assert.throws(() => readParagraphs(book, { ids: [1, 2], around: 1 }), refused(400))
    assert.throws(() => readParagraphs(book, { ids: [1], from: 3 }), refused(400))
    assert.throws(() => readParagraphs(book, { ids: [999_999_999] }), refused(404))
    assert.throws(() => readParagraphs(book, { chapterId: 999_999_999 }), refused(404))
  })

  test("only text leaves: nothing Claude reads names a page image, the PDF, or where a paragraph is on the scan", () => {
    const everything = [bookOverview(book), ...book.listChapters().map((c) => readParagraphs(book, { chapterId: c.id }))]
    // every field name there is, at any depth
    const keys = new Set<string>()
    const walk = (value: unknown) => {
      if (Array.isArray(value)) return value.forEach(walk)
      if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) { keys.add(k); walk(v) }
    }
    walk(everything)
    assert.deepEqual([...keys].sort(), ["author", "chapterId", "chapters", "from", "id", "idx", "kind", "next", "pageEnd", "pageStart", "paragraphs", "segments", "sourceText", "startPage", "status", "targetText", "title", "translated", "version"])
    // and no value is a path to the scan or the PDF
    const text = JSON.stringify(everything)
    const pdf = String(sql.prepare("SELECT source_pdf FROM book").get()?.source_pdf)
    const image = String(sql.prepare("SELECT image_path FROM page LIMIT 1").get()?.image_path)
    assert.ok(pdf.length > 5 && image.length > 5)
    for (const forbidden of [pdf, pdf.split("/").pop()!, image, "out/pages/", "/pages/page-"]) assert.ok(!text.includes(forbidden), `"${forbidden}" is in what Claude reads`)
  })
})
