// What Claude can read of the book, on a copy of the real one. Only text leaves: nothing of the scan or the PDF.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { WRITE_TOOL_NAMES } from "../../shared/live-protocol.ts"
import { RequestError, openBook, type BookReader } from "../book.ts"
import { openWriter, type Writer } from "../commands.ts"
import { bookCopy, ofTheRealBook } from "../testing.ts"
import { FIXTURE_NOTE, fixtureBook } from "./fixture-book.ts"
import { INBOX_TOOL_NAMES, OUTPUTS, QUEUED, READ_BUDGET, READ_TOOL_NAMES, SEARCH_LIMIT, bookOverview, fitzTools, glossaryEntries, makeWrite, previewWrite, proposeWrite, readParagraphs, searchBook, addFinding, type AgentLibrary } from "./tools.ts"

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

  test("glossary gives every entry: the term, its agreed form, the other accepted forms, its kind", ofTheRealBook, () => {
    const { entries } = glossaryEntries(book)
    const rows = sql.prepare("SELECT term, translation, aliases, kind FROM glossary ORDER BY term COLLATE NOCASE").all()
    assert.ok(rows.length > 10, "the copy has a glossary")
    assert.deepEqual(entries.map((e) => e.term), rows.map((r) => r.term), "every entry, by term")
    for (const [i, r] of rows.entries()) {
      const aliases = String(r.aliases ?? "").split(",").map((a) => a.trim()).filter(Boolean)
      assert.deepEqual(entries[i], { term: r.term, translation: String(r.translation).trim(), aliases, kind: r.kind })
    }
    assert.ok(entries.some((e) => e.aliases.length > 1), "an entry with several aliases has them each")
  })

  test("search finds the exact text in the source or the translation, in book order, with how often and where", () => {
    const sourceText = (id: number) => String(sql.prepare("SELECT source_text FROM segment WHERE id = ?").get(id)?.source_text)
    // a glossary term the copy has a few times, chosen from the copy rather than written here
    const hits = (text: string) => Number(sql.prepare("SELECT count(*) n FROM segment WHERE instr(source_text, ?) > 0").get(text)?.n)
    const word = String(sql.prepare("SELECT term FROM glossary ORDER BY term").all().map((r) => r.term).find((t) => hits(String(t)) > 2 && hits(String(t)) < SEARCH_LIMIT && hits(String(t).toLowerCase()) !== hits(String(t))))
    const expected = sql.prepare("SELECT s.id FROM segment s JOIN chapter c ON c.id = s.chapter_id WHERE instr(s.source_text, ?) > 0 ORDER BY c.idx, s.idx").all(word).map((r) => r.id)
    assert.ok(expected.length > 2 && expected.length < SEARCH_LIMIT, "a word the copy has a few times")
    const found = searchBook(book, { query: word })
    assert.equal(found.total, expected.length)
    assert.deepEqual(found.matches.map((m) => m.id), expected)
    for (const m of found.matches) {
      const text = sourceText(m.id)
      assert.equal(m.count, text.split(word).length - 1)
      assert.ok(m.snippet.includes(word) && text.includes(m.snippet), "a piece of the paragraph around the first one")
      assert.ok(m.snippet.length <= word.length + 80)
      assert.equal(m.chapterTitle, book.listChapters().find((c) => c.id === m.chapterId)?.title)
    }
    // exact: case counts (the word was chosen so that its lower case is found a different number of times)
    assert.equal(searchBook(book, { query: word.toLowerCase() }).total, hits(word.toLowerCase()))
    // the translation, when asked
    const korean = String(sql.prepare("SELECT target_text FROM segment WHERE target_text IS NOT NULL ORDER BY id LIMIT 1").get()?.target_text).slice(0, 6)
    const inTarget = searchBook(book, { query: korean, side: "target" })
    assert.ok(inTarget.total > 0)
    assert.equal(inTarget.total, Number(sql.prepare("SELECT count(*) n FROM segment WHERE instr(target_text, ?) > 0").get(korean)?.n))
    assert.deepEqual(searchBook(book, { query: korean }), { matches: [], total: 0 }, "the source is searched unless the translation is asked for")
    assert.deepEqual(searchBook(book, { query: "zzqqxxnotthere" }), { matches: [], total: 0 })
  })

  test("a search that finds a great deal gives the first ones and says how many there are", () => {
    const all = Number(sql.prepare("SELECT count(*) n FROM segment WHERE instr(source_text, 'the') > 0").get()?.n)
    assert.ok(all > SEARCH_LIMIT)
    const found = searchBook(book, { query: "the" })
    assert.equal(found.total, all)
    assert.equal(found.matches.length, SEARCH_LIMIT)
    // how many times, in each paragraph: "the" is in most of them more than once
    for (const m of found.matches) assert.equal(m.count, String(sql.prepare("SELECT source_text FROM segment WHERE id = ?").get(m.id)?.source_text).split("the").length - 1)
    assert.ok(found.matches.some((m) => m.count > 1))
    assert.ok(JSON.stringify(found).length < READ_BUDGET, "within what one tool result may hold")
  })

  test("search refuses what it cannot look for, saying why", () => {
    assert.throws(() => searchBook(book, { query: "" }), refused(400))
    assert.throws(() => searchBook(book, { query: "   " }), refused(400))
    assert.throws(() => searchBook(book, { query: "x".repeat(501) }), refused(400))
    assert.throws(() => searchBook(book, { query: "the", side: "both" as "source" }), refused(400))
  })

  test("only text leaves: nothing Claude reads names a page image, the PDF, or where a paragraph is on the scan", () => {
    const everything = [
      bookOverview(book), ...book.listChapters().map((c) => readParagraphs(book, { chapterId: c.id })),
      glossaryEntries(book), searchBook(book, { query: "the" }), searchBook(book, { query: "다", side: "target" }),
    ]
    // every field name there is, at any depth
    const keys = new Set<string>()
    const walk = (value: unknown) => {
      if (Array.isArray(value)) return value.forEach(walk)
      if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) { keys.add(k); walk(v) }
    }
    walk(everything)
    // (a paragraph's notes are text too: an author's in English and its translation, a translator's, and the words of
    // the translation each is placed at)
    assert.deepEqual([...keys].sort(), ["aliases", "author", "body", "chapterId", "chapterTitle", "chapters", "count", "entries", "from", "id", "idx", "kind", "matches", "next", "notes", "pageEnd", "pageStart", "paragraphs", "placedAt", "segments", "snippet", "source", "sourceText", "startPage", "status", "targetText", "term", "title", "total", "translated", "translation", "version"])
    // and no value is a path to the scan or the PDF
    const text = JSON.stringify(everything)
    const pdf = String(sql.prepare("SELECT source_pdf FROM book").get()?.source_pdf)
    const image = String(sql.prepare("SELECT image_path FROM page LIMIT 1").get()?.image_path)
    assert.ok(pdf.length > 5 && image.length > 5)
    for (const forbidden of [pdf, pdf.split("/").pop()!, image, "out/pages/", "/pages/page-"]) assert.ok(!text.includes(forbidden), `"${forbidden}" is in what Claude reads`)
  })

  test("what a read tool says goes out as text, and only once it is what that tool may say", async (t) => {
    const tools = fitzTools({ book } as never)
    const call = (name: string, args: object) => tools.find((t) => t.name === name)!.handler(args as never, {})
    const chapterId = book.listChapters()[0]!.id
    for (const [name, args] of [["book", {}], ["read", { chapterId }], ["glossary", {}], ["search", { query: "the" }]] as const) {
      const said = await call(name, args)
      assert.equal(said.isError, undefined, `${name} answers`)
      assert.deepEqual(said.content.map((block) => block.type), ["text"], `${name} says text, and nothing else`)
    }
    // a field no tool may give is refused: here where a paragraph lies on the scan
    const one = readParagraphs(book, { ids: [book.listSegments(chapterId)[0]!.id] })
    assert.equal(OUTPUTS.read.safeParse(one).success, true)
    assert.equal(OUTPUTS.read.safeParse({ segments: [{ ...one.segments[0], boxes: [{ page: 1, x: 0, y: 0, w: 1, h: 1 }] }] }).success, false)
    assert.equal(OUTPUTS.book.safeParse({ ...bookOverview(book), sourcePdf: "/x/book.pdf" }).success, false)
    // and a tool whose answer is not so says nothing of it to Claude: here the reader gives an author that is a path
    t.mock.method(console, "error", () => {})
    const odd = { ...book, getBook: () => ({ ...book.getBook(), author: { path: "/x/book.pdf" } }) } as never as BookReader
    const said = await fitzTools({ book: odd } as never).find((tool) => tool.name === "book")!.handler({} as never, {})
    assert.equal(said.isError, true)
    assert.ok(!JSON.stringify(said).includes("/x/book.pdf"))
  })
})

describe("what Claude writes to the book", () => {
  let dir: string
  let n = 0
  const open: { close: () => void }[] = []
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-write-tools-")) })
  after(() => {
    for (const o of open) o.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const refused = (status: number, message?: RegExp) => (e: unknown) => e instanceof RequestError && e.status === status && (!message || message.test(e.message))
  /** The fixture book: ¶1 and ¶2 are translated (draft), ¶3 to ¶5 are not. */
  const library = async () => {
    const path = await fixtureBook(join(dir, `book-${n++}.db`))
    const book = openBook(path)
    const writer = openWriter(path)
    const sql = new DatabaseSync(path, { readOnly: true })
    open.push(book, writer, sql)
    const row = (id: number) => ({ ...sql.prepare("SELECT * FROM segment WHERE id = ?").get(id) })
    const ops = () => sql.prepare("SELECT name, actor, tool_use_id, segment_ids FROM ops ORDER BY id").all().map((r) => ({ ...r }))
    return { book, writer, sql, row, ops }
  }
  /** A write as its card, allowed, makes it: proposed as the card is shown (where it is a text of the book), then made. */
  const allowed = (library: AgentLibrary, name: string, input: Record<string, unknown>, toolUseId: string) => {
    proposeWrite(library, name, input, toolUseId)
    return makeWrite(library, name, input, toolUseId)
  }

  test("a translation is proposed as Claude's and, allowed, taken as a draft — the translator's answer — under the tool call that made it", async () => {
    const { book, writer, row, ops } = await library()
    const version = Number(row(3).version)
    const input = { id: 3, text: "마라가 장부를 맡았다.", expectVersion: version }
    assert.equal(typeof proposeWrite({ book, writer }, "set_translation", input, "toolu_1"), "number")
    assert.equal(row(3).target_doc, null, "proposed, not written")
    const wrote = makeWrite({ book, writer }, "set_translation", input, "toolu_1")
    assert.deepEqual(wrote, { id: 3, status: "draft", version: row(3).version, targetText: "마라가 장부를 맡았다." })
    assert.ok(Number(row(3).version) > version)
    assert.equal(row(3).target_doc, JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "마라가 장부를 맡았다." }] }] }))
    assert.deepEqual(ops(), [{ name: "propose", actor: "agent", tool_use_id: "toolu_1", segment_ids: "[3]" }, { name: "acceptProposal", actor: "translator", tool_use_id: "toolu_1", segment_ids: "[3]" }])
    // and it is taken back by that tool call: the taking and the proposing
    assert.equal(writer.undoAgent(["toolu_1"]).length, 2)
    assert.equal(row(3).target_doc, null)
    assert.equal(row(3).status, "untranslated")
  })

  test("each line is a block of the translation; blank lines and the space around a line are dropped", async () => {
    const { book, writer, row } = await library()
    const wrote = allowed({ book, writer }, "set_translation", { id: 3, text: "  첫 줄  \n\n둘째 줄\n", expectVersion: Number(row(3).version) }, "toolu_1")
    assert.equal(wrote.targetText, "첫 줄\n둘째 줄")
    assert.equal(JSON.parse(String(row(3).target_doc)).content.length, 2)
  })

  test("a paragraph the translator had confirmed goes back to draft: confirming is the translator's", async () => {
    const { book, writer, row } = await library()
    writer.execute("updateSegment", { id: 2, status: "final" })
    const preview = previewWrite(book, "set_translation", { id: 2, text: "항구가 먼저 깼다.", expectVersion: Number(row(2).version) })
    assert.deepEqual(preview, { kind: "translation", segmentId: 2, before: String(row(2).target_text), after: "항구가 먼저 깼다.", status: "final", demoted: true })
    assert.equal(allowed({ book, writer }, "set_translation", { id: 2, text: "항구가 먼저 깼다.", expectVersion: Number(row(2).version) }, "toolu_1").status, "draft")
  })

  test("what a write would do is worked out before anyone is asked, and changes nothing", async () => {
    const { book, row, ops } = await library()
    const before = row(3)
    assert.deepEqual(previewWrite(book, "set_translation", { id: 3, text: "마라가 장부를 맡았다.\n\n", expectVersion: Number(before.version) }), { kind: "translation", segmentId: 3, before: "", after: "마라가 장부를 맡았다.", status: "untranslated", demoted: false })
    assert.deepEqual(row(3), before)
    assert.deepEqual(ops(), [])
  })

  test("a write that cannot be made is refused before it is asked about and when it is made, saying why — and writes nothing", async () => {
    const { book, writer, row, ops } = await library()
    const v = (id: number) => Number(row(id).version)
    const cases: [Record<string, unknown>, number, RegExp][] = [
      [{ id: 3, text: "번역", expectVersion: v(3) + 1 }, 409, /¶3 changed since you read it; read it again/],
      [{ id: 999, text: "번역", expectVersion: 1 }, 404, /paragraph 999 not found/],
      [{ id: 3, text: " \n ", expectVersion: v(3) }, 400, /empty/],
      [{ id: 2, text: String(row(2).target_text), expectVersion: v(2) }, 400, /already/],
      [{ id: 3, text: "번역" }, 400, /expectVersion/],
      [{ id: "3", text: "번역", expectVersion: v(3) }, 400, /id/],
      [{ id: 3, text: "번역", expectVersion: v(3), status: "final" }, 400, /status/],
    ]
    for (const [input, status, message] of cases) {
      assert.throws(() => previewWrite(book, "set_translation", input), refused(status, message), JSON.stringify(input))
      assert.throws(() => proposeWrite({ book, writer }, "set_translation", input, "toolu_1"), refused(status, message), JSON.stringify(input))
      assert.throws(() => makeWrite({ book, writer }, "set_translation", input, "toolu_1"), refused(status, message), JSON.stringify(input))
    }
    assert.throws(() => previewWrite(book, "delete_everything", {}), refused(404))
    assert.throws(() => proposeWrite({ book, writer }, "set_translation", { id: 3, text: "번역", expectVersion: v(3) }, ""), /tool call/, "a change with no tool call to its name could not be taken back by it")
    assert.throws(() => makeWrite({ book, writer }, "set_translation", { id: 3, text: "번역", expectVersion: v(3) }, ""), /tool call/)
    // a text of the book is written only through its card
    assert.throws(() => makeWrite({ book, writer }, "set_translation", { id: 3, text: "번역", expectVersion: v(3) }, "toolu_1"), /proposed nothing/)
    assert.deepEqual(ops(), [])
  })

  test("a paragraph changed between the asking and the writing is not overwritten", async () => {
    const { book, writer, row } = await library()
    const input = { id: 3, text: "Claude의 번역", expectVersion: Number(row(3).version) }
    proposeWrite({ book, writer }, "set_translation", input, "toolu_1")
    writer.execute("updateSegment", { id: 3, targetDoc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "번역자의 번역" }] }] } })
    assert.throws(() => makeWrite({ book, writer }, "set_translation", input, "toolu_1"), refused(409, /read it again/))
    assert.equal(row(3).target_text, "번역자의 번역")
  })

  const EM = [{ type: "italic" }]
  const text = (value: string, marks?: { type: string }[]) => ({ type: "text", text: value, ...(marks && { marks }) })
  const docOf = (...blocks: ReturnType<typeof text>[][]) => ({ type: "doc", content: blocks.map((content) => ({ type: "paragraph", content })) })

  test("edit_translation changes the quoted words only: the other words, the other blocks and their marks stay", async () => {
    const { book, writer, row, ops } = await library()
    const [first, second] = [[text("노란 "), text("바나나", EM), text("를 샀다.")], [text("두 번째 블록.")]]
    writer.execute("updateSegment", { id: 3, targetDoc: docOf(first, second), status: "reviewed" })
    const was = row(3)
    const input = { id: 3, quote: "노란", replacement: "초록", expectVersion: Number(was.version) }
    assert.deepEqual(previewWrite(book, "edit_translation", input), { kind: "translation", segmentId: 3, before: "노란 바나나를 샀다.\n두 번째 블록.", after: "초록 바나나를 샀다.\n두 번째 블록.", status: "reviewed", demoted: true })
    assert.deepEqual(row(3), was, "the preview changes nothing")
    const wrote = allowed({ book, writer }, "edit_translation", input, "toolu_e1")
    assert.deepEqual(wrote, { id: 3, status: "draft", version: row(3).version, targetText: "초록 바나나를 샀다.\n두 번째 블록." })
    assert.deepEqual(JSON.parse(String(row(3).target_doc)), docOf([text("초록 "), ...first.slice(1)], second))
    assert.deepEqual(ops().at(-1), { name: "acceptProposal", actor: "translator", tool_use_id: "toolu_e1", segment_ids: "[3]" })
    // an empty replacement takes the words out
    allowed({ book, writer }, "edit_translation", { id: 3, quote: " 블록", replacement: "", expectVersion: Number(row(3).version) }, "toolu_e2")
    assert.equal(row(3).target_text, "초록 바나나를 샀다.\n두 번째.")
    // and both are taken back: the marks, the words and the status as they were
    assert.equal(writer.undoAgent(["toolu_e1", "toolu_e2"]).length, 4)
    assert.deepEqual([row(3).target_doc, row(3).status], [was.target_doc, "reviewed"])
  })

  test("edit_translation is refused, before it is asked about and when it is made, when it cannot change just those words", async () => {
    const { book, writer, row, ops } = await library()
    writer.execute("updateSegment", { id: 3, targetDoc: docOf([text("바나나 한 개.")], [text("바나나 두 개.")], [text("가나가나가")]) })
    const before = [row(3), ops()]
    const v = Number(row(3).version)
    const cases: [Record<string, unknown>, number, RegExp][] = [
      [{ quote: "바나나", replacement: "사과" }, 400, /more than once.*quote more/],
      [{ quote: "가나가", replacement: "x" }, 400, /more than once/],
      [{ quote: "포도", replacement: "사과" }, 400, /“포도” is not in ¶3's translation/],
      [{ quote: "개.\n바나나", replacement: "개. 바나나" }, 400, /one block/],
      [{ quote: "한 개", replacement: "한\n개" }, 400, /one block/],
      [{ quote: "바나나 한 개.", replacement: " " }, 400, /empty a block.*set_translation/],
      [{ quote: "한 개", replacement: "한 개" }, 400, /already this text/],
      [{ quote: "", replacement: "x" }, 400, /quote/],
      [{ quote: "한 개" }, 400, /replacement/],
      [{ quote: "한 개", replacement: "두 개", status: "final" }, 400, /status/],
      // the version comes first: words that went with a change are not reported as missing
      [{ quote: "포도", replacement: "사과", expectVersion: v - 1 }, 409, /¶3 changed since you read it/],
      [{ id: 4, quote: "장부", replacement: "책", expectVersion: Number(row(4).version) }, 400, /no translation yet.*set_translation/],
      [{ id: 999, quote: "x", replacement: "y" }, 404, /paragraph 999 not found/],
    ]
    for (const [given, status, message] of cases) {
      const input = { id: 3, expectVersion: v, ...given }
      assert.throws(() => previewWrite(book, "edit_translation", input), refused(status, message), JSON.stringify(input))
      assert.throws(() => makeWrite({ book, writer }, "edit_translation", input, "toolu_1"), refused(status, message), JSON.stringify(input))
    }
    assert.throws(() => makeWrite({ book, writer }, "edit_translation", { id: 3, quote: "한 개", replacement: "두 개", expectVersion: v }, ""), /tool call/)
    assert.deepEqual([row(3), ops()], before, "nothing was written")
  })

  test("words that stand where a block breaks, or run over a mark's edge, are found as they read", async () => {
    const { book, writer, row } = await library()
    writer.execute("updateSegment", { id: 3, targetDoc: docOf([text("앞 "), text("기울인", EM), text(" 뒤")], [text("끝")]) })
    let call = 0
    const edit = (quote: string, replacement: string) => allowed({ book, writer }, "edit_translation", { id: 3, quote, replacement, expectVersion: Number(row(3).version) }, `toolu_${++call}`)
    edit("앞 기울", "새 ")
    assert.deepEqual(JSON.parse(String(row(3).target_doc)), docOf([text("새 "), text("인", EM), text(" 뒤")], [text("끝")]))
    edit("끝", "마지막")
    assert.equal(row(3).target_text, "새 인 뒤\n마지막")
    // a blank line the translator left is theirs: it stands in the way of no other edit
    writer.execute("updateSegment", { id: 3, targetDoc: docOf([text("첫 줄")], [], [text("셋째 줄")]) })
    edit("셋째", "마지막")
    assert.equal(row(3).target_text, "첫 줄\n\n마지막 줄")
    assert.throws(() => edit("첫 줄", ""), refused(400, /empty a block/))
  })

  test("a write says which paragraph it wrote and the translation that was there, once it is made — and only then", async () => {
    const { book, writer, row } = await library()
    const wrote: [number, string][] = []
    const lib = {
      book, writer,
      wrote: (id: number, before: string, version: number) => {
        wrote.push([id, before])
        assert.equal(version, row(id).version, "the version it has now")
      },
    }
    const was = String(row(2).target_text)
    previewWrite(book, "edit_translation", { id: 2, quote: "등불", replacement: "가로등", expectVersion: Number(row(2).version) })
    assert.throws(() => makeWrite(lib, "edit_translation", { id: 2, quote: "없는 말", replacement: "x", expectVersion: Number(row(2).version) }, "toolu_1"), refused(400))
    assert.deepEqual(wrote, [], "neither a preview nor a refused write")
    allowed(lib, "edit_translation", { id: 2, quote: "등불", replacement: "가로등", expectVersion: Number(row(2).version) }, "toolu_1")
    allowed(lib, "set_translation", { id: 3, text: "마라가 장부를 맡았다.", expectVersion: Number(row(3).version) }, "toolu_2")
    allowed(lib, "edit_translation", { id: 3, quote: "마라", replacement: "그녀", expectVersion: Number(row(3).version) }, "toolu_3")
    assert.deepEqual(wrote, [[2, was], [3, ""], [3, "마라가 장부를 맡았다."]])
  })

  test("every tool Claude can read or write with is served, and no other", async () => {
    const { book, writer } = await library()
    assert.deepEqual(fitzTools({ book, writer }).map((t) => t.name).sort(), [...READ_TOOL_NAMES, ...WRITE_TOOL_NAMES, ...INBOX_TOOL_NAMES].sort())
  })

  test("what a write tool says goes out as text, and only once it is what that tool may say", async () => {
    const { book, writer, row } = await library()
    const tools = fitzTools({ book, writer })
    // each as its card, allowed, has it: what is a text of the book proposed first
    const call = (name: string, args: object) => {
      proposeWrite({ book, writer }, name, args, `toolu_${name}`)
      return tools.find((t) => t.name === name)!.handler(args as never, { _meta: { "claudecode/toolUseId": `toolu_${name}` } })
    }
    const v = (id: number) => Number(row(id).version)
    const writes: [string, () => object][] = [
      ["add_translator_note", () => ({ id: 2, quote: "등불", body: "역자 주.", expectVersion: v(2) })],
      ["set_note", () => ({ noteId: FIXTURE_NOTE.id, body: "부두의 등불은 1912년까지 가스로 켰다.", expectBody: null })],
      ["set_glossary_term", () => ({ term: "harbour", translation: "항구", expectTranslation: null })],
      ["set_translation", () => ({ id: 3, text: "마라가 장부를 맡았다.", expectVersion: v(3) })],
      ["edit_translation", () => ({ id: 3, quote: "장부", replacement: "회계", expectVersion: v(3) })],
    ]
    for (const [name, args] of writes) {
      const said = await call(name, args())
      assert.equal(said.isError, undefined, `${name} answers: ${JSON.stringify(said.content)}`)
      assert.deepEqual(said.content.map((block) => block.type), ["text"], `${name} says text, and nothing else`)
    }
  })

  test("a write put in the translator's proposals unasked is not made: Claude is told so, under its proposal's number, in the tool's own answer", async () => {
    const { book, writer, row, ops } = await library()
    const queued = new Set(["toolu_s", "toolu_n", "toolu_g"])
    const tools = fitzTools({ book, writer, queued: (id) => queued.delete(id) })
    const was = [row(3), row(2)]
    const writes: [string, string, object][] = [
      ["set_translation", "toolu_s", { id: 3, text: "마라가 장부를 맡았다.", expectVersion: Number(row(3).version) }],
      ["add_translator_note", "toolu_n", { id: 2, quote: "등불", body: "가스등이었다.", expectVersion: Number(row(2).version) }],
      ["set_glossary_term", "toolu_g", { term: "harbour", translation: "항구", expectTranslation: null }],
    ]
    for (const [name, id, args] of writes) {
      const proposal = proposeWrite({ book, writer }, name, args, id)
      const said = await tools.find((t) => t.name === name)!.handler(args as never, { _meta: { "claudecode/toolUseId": id } })
      assert.equal(said.isError, undefined, `${name}: ${JSON.stringify(said.content)}`)
      assert.deepEqual(JSON.parse((said.content[0] as { text: string }).text), { proposed: proposal, written: false, said: QUEUED })
    }
    assert.deepEqual([row(3), row(2)], was, "nothing is written")
    assert.deepEqual(ops().map((o) => o.name), ["propose", "propose", "propose"])
  })

  test("each answer a tool gives Claude is heard before it goes, exactly as it goes; what cannot be kept does not go", async (t) => {
    const { book, writer } = await library()
    const heard: [string, string, string][] = []
    const extra = { _meta: { "claudecode/toolUseId": "toolu_kept" } }
    const call = async (sent: (tool: string, id: string, text: string) => void, name: string, args: object) =>
      fitzTools({ book, writer, sent }).find((tool) => tool.name === name)!.handler(args as never, extra)
    const keep = (tool: string, id: string, text: string) => { heard.push([tool, id, text]) }
    // an answer, and a refusal: both go, and both are heard
    const answered = await call(keep, "glossary", {})
    const refused = await call(keep, "read", { ids: [999] })
    assert.equal(refused.isError, true)
    const textOf = (said: typeof answered) => (said.content[0] as { text: string }).text
    assert.deepEqual(heard, [["glossary", "toolu_kept", textOf(answered)], ["read", "toolu_kept", textOf(refused)]])
    // a record that cannot be kept: the answer does not go, only words that are the same every time
    t.mock.method(console, "error", () => {})
    const unkept = await call(() => { throw new Error("disk full") }, "glossary", {})
    assert.equal(unkept.isError, true)
    assert.ok(!JSON.stringify(unkept).includes("entries"))
  })

  test("a failure fitz did not mean is not said to Claude: what failed may name a file, so only the log hears it", async (t) => {
    const { book, writer } = await library()
    const where = "/Users/someone/.fitz/book/book.db"
    const broken = { ...book, getBook: () => { throw new Error(`unable to open database file ${where}`) } } as BookReader
    const logged = t.mock.method(console, "error", () => {})
    const said = await fitzTools({ book: broken, writer }).find((tool) => tool.name === "book")!.handler({} as never, {})
    assert.equal(said.isError, true)
    assert.ok(!JSON.stringify(said).includes(where), "the path is not in what Claude is told")
    assert.ok(logged.mock.calls.some((call) => String(call.arguments.at(-1)).includes(where)), "the log has it")
  })

  // ── the glossary ──
  const term = (sql: DatabaseSync, name: string) => sql.prepare("SELECT term, translation, aliases, kind FROM glossary WHERE term = ?").get(name) ?? null

  test("an agreed form is shown before it is set: the term as it is and as it would be", async () => {
    const { book } = await library()
    assert.deepEqual(previewWrite(book, "set_glossary_term", { term: "inspector", translation: "감독관", expectTranslation: "감찰관" }), {
      kind: "term", term: "inspector", before: { translation: "감찰관", aliases: "", kind: "other" }, after: { translation: "감독관", aliases: "", kind: "other" },
    })
    // a term not in the glossary is added: nothing before it
    assert.deepEqual(previewWrite(book, "set_glossary_term", { term: "harbour", translation: "항구", aliases: ["포구"], kind: "place", expectTranslation: null }), {
      kind: "term", term: "harbour", before: null, after: { translation: "항구", aliases: "포구", kind: "place" },
    })
  })

  test("set through its card, it is proposed as Claude's and taken as the translator's; let in unasked by the book's rules, it is Claude's change; what was not named stays", async () => {
    const { book, writer, sql, ops } = await library()
    writer.execute("setGlossaryTerm", { bookId: 1, term: "inspector", translation: "감찰관", aliases: "검사관", kind: "person" })
    const made = allowed({ book, writer }, "set_glossary_term", { term: "inspector", translation: "감독관", expectTranslation: "감찰관" }, "toolu_9")
    assert.deepEqual(made, { term: "inspector", translation: "감독관", aliases: "검사관", kind: "person" })
    assert.deepEqual({ ...term(sql, "inspector") }, { term: "inspector", translation: "감독관", aliases: "검사관", kind: "person" })
    assert.deepEqual(ops().slice(-2).map((o) => [o.name, o.actor, o.tool_use_id]), [["propose", "agent", "toolu_9"], ["acceptProposal", "translator", "toolu_9"]])
    // the glossary's `auto`: no card, nothing proposed — written as Claude's
    makeWrite({ book, writer }, "set_glossary_term", { term: "inspector", translation: "감시관", expectTranslation: "감독관" }, "toolu_10")
    assert.equal(term(sql, "inspector")?.translation, "감시관")
    assert.deepEqual(ops().at(-1), { name: "setGlossaryTerm", actor: "agent", tool_use_id: "toolu_10", segment_ids: "[]" })
  })

  test("what cannot be set is refused, saying why: changed since it was read, already so, a term written otherwise, no form", async () => {
    const { book, writer } = await library()
    assert.throws(() => previewWrite(book, "set_glossary_term", { term: "inspector", translation: "감독관", expectTranslation: "검사관" }), refused(409, /changed since you read it/))
    assert.throws(() => previewWrite(book, "set_glossary_term", { term: "inspector", translation: "감독관", expectTranslation: null }), refused(409, /changed since you read it/))
    assert.throws(() => previewWrite(book, "set_glossary_term", { term: "harbour", translation: "항구", expectTranslation: "항구" }), refused(409, /not in the glossary/))
    assert.throws(() => previewWrite(book, "set_glossary_term", { term: "inspector", translation: "감찰관", expectTranslation: "감찰관" }), refused(400, /already/))
    assert.throws(() => previewWrite(book, "set_glossary_term", { term: "Inspector", translation: "감독관", expectTranslation: null }), refused(400, /“inspector”/))
    assert.throws(() => previewWrite(book, "set_glossary_term", { term: "inspector", translation: " ", expectTranslation: "감찰관" }), refused(400))
    // changed by the translator between the card and the answer: the write is refused, not made over it
    writer.execute("setGlossaryTerm", { bookId: 1, term: "inspector", translation: "조사관", kind: "other" })
    assert.throws(() => makeWrite({ book, writer }, "set_glossary_term", { term: "inspector", translation: "감독관", expectTranslation: "감찰관" }, "toolu_9"), refused(409))
  })

  // ── notes ──
  const noteRow = (sql: DatabaseSync, id: number) => ({ ...sql.prepare("SELECT id, segment_id, kind, tgt_exact, body_target FROM note WHERE id = ?").get(id) })

  test("read gives a paragraph's notes, where it has some: an author's in English, with its translation; where each is placed", async () => {
    const { book } = await library()
    const { segments } = readParagraphs(book, { ids: [1, 2] })
    assert.equal("notes" in segments[0]!, false, "none, and nothing said of them")
    assert.deepEqual((segments[1] as { notes?: unknown }).notes, [{ id: FIXTURE_NOTE.id, kind: "author", source: FIXTURE_NOTE.body, body: null, placedAt: null }])
  })

  test("a translator's note at words of the translation is shown and proposed, then, allowed, taken as the translator's — placed at them, under the tool call", async () => {
    const { book, writer, sql, row, ops } = await library()
    const input = { id: 2, quote: "등불", body: "가스등이었다.", expectVersion: Number(row(2).version) }
    assert.deepEqual(previewWrite(book, "add_translator_note", input), { kind: "note", segmentId: 2, noteId: null, noteKind: "translator", quote: "등불", source: null, before: null, after: "가스등이었다." })
    const made = allowed({ book, writer }, "add_translator_note", input, "toolu_n1") as { id: number }
    assert.deepEqual(noteRow(sql, made.id), { id: made.id, segment_id: 2, kind: "translator", tgt_exact: "등불", body_target: "가스등이었다." })
    assert.deepEqual(ops().slice(-2), [{ name: "propose", actor: "agent", tool_use_id: "toolu_n1", segment_ids: "[2]" }, { name: "acceptProposal", actor: "translator", tool_use_id: "toolu_n1", segment_ids: "[2]" }])
  })

  test("a translator's note that cannot be placed is refused, saying why", async () => {
    const { book, row } = await library()
    const v = (id: number) => Number(row(id).version)
    assert.throws(() => previewWrite(book, "add_translator_note", { id: 2, quote: "가로등", body: "x", expectVersion: v(2) }), refused(400, /not in ¶2's translation/))
    assert.throws(() => previewWrite(book, "add_translator_note", { id: 3, quote: "장부", body: "x", expectVersion: v(3) }), refused(400, /no translation/))
    assert.throws(() => previewWrite(book, "add_translator_note", { id: 2, quote: "등불", body: "x", expectVersion: v(2) - 1 }), refused(409, /changed since/))
    assert.throws(() => previewWrite(book, "add_translator_note", { id: 2, quote: "등불", body: "  ", expectVersion: v(2) }), refused(400))
  })

  test("an author's note is translated over its text as Claude read it: shown and proposed, then, allowed, taken as the translator's", async () => {
    const { book, writer, sql, ops } = await library()
    const input = { noteId: FIXTURE_NOTE.id, body: "부두의 등불은 1912년까지 가스로 켰다.", expectBody: null }
    assert.deepEqual(previewWrite(book, "set_note", input), { kind: "note", segmentId: 2, noteId: FIXTURE_NOTE.id, noteKind: "author", quote: null, source: FIXTURE_NOTE.body, before: null, after: input.body })
    allowed({ book, writer }, "set_note", input, "toolu_n2")
    assert.equal(noteRow(sql, FIXTURE_NOTE.id).body_target, input.body)
    assert.deepEqual(ops().slice(-2), [{ name: "propose", actor: "agent", tool_use_id: "toolu_n2", segment_ids: "[2]" }, { name: "acceptProposal", actor: "translator", tool_use_id: "toolu_n2", segment_ids: "[2]" }])
    // read again it says so; set over what was read before, it is refused
    assert.throws(() => previewWrite(book, "set_note", { ...input, body: "다른 번역" }), refused(409, /changed since you read it/))
    assert.throws(() => previewWrite(book, "set_note", { noteId: 99, body: "x", expectBody: null }), refused(404))
    assert.throws(() => previewWrite(book, "set_note", { noteId: FIXTURE_NOTE.id, body: input.body, expectBody: input.body }), refused(400, /already/))
  })

  test("what Claude finds goes into the wiki's inbox as Claude's — under its tool call, with its conversation and model — once; read gives the notes for readers to look up for", async () => {
    const { book, writer, sql, ops } = await library()
    const { source_text: text3, version } = sql.prepare("SELECT source_text, version FROM segment WHERE id = 3").get()!
    const at = String(text3).indexOf("the ledger")
    const note = writer.execute("addInboxNote", { segmentId: 3, at: { start: at, end: at + "the ledger".length, expectVersion: Number(version) }, body: "장부란?" }) as { id: number }
    assert.deepEqual(readParagraphs(book, { ids: [3] }).segments[0]!.forReaders, [{ id: note.id, words: "the ledger", line: "장부란?" }])

    const by = () => ({ conversationId: "c", model: "claude-haiku-5-5" })
    const page = { url: "https://example.org/harbor", title: "Harbor records", publisher: "Port office", tier: 2 }
    const found = { text: "장부는 항구의 기록이었다.", evidence: [{ kind: "web", page, quote: "kept the books" }], segmentId: 3, chapterId: null, parentId: note.id }
    const first = addFinding({ book, writer, by }, found, "toolu_f1")
    // the same fact, its blanks aside: the one there, nothing added
    assert.deepEqual(addFinding({ book, writer, by }, { ...found, text: " 장부는  항구의 기록이었다." }, "toolu_f2"), first)
    assert.deepEqual({ ...sql.prepare("SELECT kind, segment_id, parent_id, state FROM wiki_inbox WHERE id = ?").get(first.id) }, { kind: "fact", segment_id: 3, parent_id: note.id, state: "open" })
    assert.deepEqual(ops().filter((o) => o.name === "addInboxFinding"), [{ name: "addInboxFinding", actor: "agent", tool_use_id: "toolu_f1", segment_ids: "[3]" }])
    assert.deepEqual({ ...sql.prepare("SELECT conversation_id, model FROM ops WHERE tool_use_id = 'toolu_f1'").get() }, { conversation_id: "c", model: "claude-haiku-5-5" })
    // refused, saying why
    assert.throws(() => addFinding({ book, writer, by }, { ...found, chapterId: 1 }, "toolu_f3"), refused(400, /one of them/))
    assert.throws(() => addFinding({ book, writer, by }, { ...found, evidence: [{ kind: "web", page: { ...page, url: "file:///etc/hosts" }, quote: "x" }] }, "toolu_f4"), refused(400))
    // taken back by its tool call, as Claude's writes are
    assert.equal(writer.undoAgent(["toolu_f1"]).length, 1)
    assert.equal(sql.prepare("SELECT count(*) n FROM wiki_inbox WHERE kind = 'fact'").get()!.n, 0)
  })
})
