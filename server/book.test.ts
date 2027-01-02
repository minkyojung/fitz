// Reading the book, against the development copy of the real one (scripts/dev-data.sh) and small databases built
// from db/schema.sql. What the copy holds is counted here with plain SQL and compared with what book.ts answers,
// so the tests hold for any copy, whenever it was made.
import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import type { Cycle, Doc } from "../shared/protocol.ts"
import { termPattern } from "../shared/glossary-rule.ts"
import { answer } from "./answer.ts"
import { RequestError, openBook, openReadOnly } from "./book.ts"
import { openWriter, type Writer } from "./commands.ts"
import { LATEST } from "./migrate.ts"
import { NOTHING_SET, openSettings } from "./settings.ts"
import { stubAccount } from "./agent/stub-session.ts"
import { openAbout } from "./about.ts"
import { openAppearance } from "./appearance.ts"
import { bookCopy, newBook, ofTheRealBook } from "./testing.ts"

const ROOT = resolve(import.meta.dirname, "..")
const SCHEMA = readFileSync(join(ROOT, "db/schema.sql"), "utf8")

/** Plain text of a document as the data contract has it: text nodes joined, paragraphs joined by a newline. */
const docText = (doc: Doc) => doc.content.map((p) => (p.content ?? []).map((n) => n.text).join("")).join("\n")
const sha = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex")
const pm = (text: string, marks?: { type: string }[]) =>
  JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text, ...(marks ? { marks } : {}) }] }] })

describe("the development copy of the book", () => {
  let work: string
  let COPY: string
  let sql: DatabaseSync
  let book: ReturnType<typeof openBook>
  let writer: Writer
  let shaBefore: string
  const count = (query: string, ...params: number[]) => Number(Object.values(sql.prepare(query).get(...params) ?? {})[0])

  before(async () => {
    work = mkdtempSync(join(tmpdir(), "fitz-book-copy-"))
    COPY = (await bookCopy(work, "migrated")).path
    shaBefore = sha(COPY)
    sql = new DatabaseSync(COPY, { readOnly: true })
    book = openBook(COPY)
    writer = openWriter(COPY)
  })
  after(() => {
    book?.close()
    writer?.close()
    sql?.close()
    if (work) rmSync(work, { recursive: true, force: true })
  })

  test("chapters, paragraphs and translated paragraphs match the database", (t) => {
    const chapters = book.listChapters()
    const segments = chapters.flatMap((c) => book.listSegments(c.id))
    const translated = segments.filter((s) => s.targetDoc !== null)
    t.diagnostic(`chapters ${chapters.length}, paragraphs ${segments.length}, translated ${translated.length}`)
    assert.ok(chapters.length > 0 && segments.length > 0)
    assert.equal(chapters.length, count("SELECT count(*) FROM chapter"))
    assert.equal(segments.length, count("SELECT count(*) FROM segment"))
    assert.equal(translated.length, count("SELECT count(*) FROM segment WHERE target_doc IS NOT NULL"))
    assert.equal(new Set(segments.map((s) => s.id)).size, segments.length, "no paragraph is listed twice")
  })

  test("the book is the one in the database", () => {
    const row = sql.prepare("SELECT id, title, author FROM book ORDER BY id LIMIT 1").get()
    assert.deepEqual(book.getBook(), { id: row?.id, title: row?.title, author: row?.author })
  })

  test("chapters come in book order with their counts", () => {
    const chapters = book.listChapters()
    assert.deepEqual(chapters.map((c) => c.idx), chapters.map((_, i) => i))
    for (const c of chapters) {
      assert.equal(c.segmentCount, count("SELECT count(*) FROM segment WHERE chapter_id = ?", c.id), `segmentCount of chapter ${c.id}`)
      assert.equal(c.translatedCount, count("SELECT count(*) FROM segment WHERE chapter_id = ? AND target_doc IS NOT NULL", c.id), `translatedCount of chapter ${c.id}`)
      assert.equal(c.confirmedCount, count("SELECT count(*) FROM segment WHERE chapter_id = ? AND status IN ('reviewed','final')", c.id), `confirmedCount of chapter ${c.id}`)
      assert.equal(c.verifiedCount, count("SELECT count(*) FROM segment WHERE chapter_id = ? AND verified = 1", c.id), `verifiedCount of chapter ${c.id}`)
    }
    const titles = sql.prepare("SELECT title FROM chapter ORDER BY idx").all().map((r) => r.title)
    assert.deepEqual(chapters.map((c) => c.title), titles)
  })

  test("a chapter's paragraphs come in order, each with its text", () => {
    for (const c of book.listChapters()) {
      const segments = book.listSegments(c.id)
      assert.equal(segments.length, c.segmentCount)
      assert.deepEqual(segments.map((s) => s.idx), segments.map((_, i) => i), `order in chapter ${c.id}`)
      for (const s of segments) {
        assert.equal(s.chapterId, c.id)
        assert.equal(s.sourceText, docText(s.sourceDoc), `source text of paragraph ${s.id}`)
        if (s.targetDoc === null) {
          assert.equal(s.targetText, null, `paragraph ${s.id} has no translation`)
          assert.equal(s.status, "untranslated")
        } else {
          assert.equal(s.targetText, docText(s.targetDoc), `target text of paragraph ${s.id}`)
        }
      }
    }
  })

  test("a paragraph is what its row holds", () => {
    const row = sql.prepare("SELECT * FROM segment WHERE target_doc IS NOT NULL ORDER BY id LIMIT 1").get()
    assert.ok(row, "the copy has a translated paragraph")
    const found = book.listSegments(Number(row.chapter_id)).find((s) => s.id === row.id)
    assert.deepEqual(found, {
      id: row.id, chapterId: row.chapter_id, idx: row.idx, kind: row.kind, pageStart: row.page_start, pageEnd: row.page_end,
      sourceText: row.source_text, sourceDoc: JSON.parse(String(row.source_doc)), ocrText: row.ocr_text,
      boxes: sql.prepare("SELECT page_no pageNo, x0, y0, x1, y1 FROM segment_box WHERE segment_id = ? ORDER BY page_no").all(Number(row.id)).map((b) => ({ ...b })),
      targetText: row.target_text, targetDoc: JSON.parse(String(row.target_doc)),
      status: row.status, verified: row.verified === 1, version: row.version, drafts: { source: null, target: null }, sourceBefore: null,
    })
  })

  test("every paragraph comes with its boxes on the scan, as fractions of the page", () => {
    const segments = book.listChapters().flatMap((c) => book.listSegments(c.id))
    const boxes = segments.flatMap((s) => s.boxes.map((b) => ({ ...b, segmentId: s.id, pageStart: s.pageStart, pageEnd: s.pageEnd })))
    assert.equal(boxes.length, count("SELECT count(*) FROM segment_box"))
    for (const b of boxes) {
      assert.ok(0 <= b.x0 && b.x0 < b.x1 && b.x1 <= 1 && 0 <= b.y0 && b.y0 < b.y1 && b.y1 <= 1, `box of paragraph ${b.segmentId} on p. ${b.pageNo}`)
    }
    const pages = new Set(book.listPages().map((p) => p.pageNo))
    assert.ok(boxes.every((b) => pages.has(b.pageNo)), "every box is on a page there is a scan of")
    assert.equal(segments.filter((s) => s.boxes.length === 0).length, count("SELECT count(*) FROM segment WHERE id NOT IN (SELECT segment_id FROM segment_box)"))
    assert.equal(segments.filter((s) => s.ocrText === null).length, count("SELECT count(*) FROM segment WHERE ocr_text IS NULL"))
  })

  test("the pages come in the order of the PDF, each with the address of its picture", ofTheRealBook, () => {
    const pages = book.listPages()
    const rows = sql.prepare("SELECT page_no, pdf_index, image_path FROM page ORDER BY pdf_index").all()
    assert.equal(pages.length, rows.length)
    assert.ok(pages.length > 0)
    assert.deepEqual(pages, rows.map((r) => ({ pageNo: r.page_no, pdfIndex: r.pdf_index, image: `/pages/${String(r.image_path).split("/").pop()}` })))
    assert.ok(pages.some((p) => p.pageNo <= 0), "front matter has page numbers of 0 and below")
  })

  test("the database is opened read-only", () => {
    const db = openReadOnly(COPY)
    try {
      assert.throws(() => db.exec("UPDATE meta SET value = value"), /readonly/)
      assert.throws(() => db.exec("CREATE TABLE nope (x)"), /readonly/)
    } finally {
      db.close()
    }
  })

  test("requests are answered by name, with what was sent checked", () => {
    const library = { book, writer, settings: openSettings(join(work, "settings.json")), claude: stubAccount(), appearance: openAppearance(null), about: openAbout({ dbPath: "book.db", backupDir: "backups", logFile: null, shell: null }) }
    const chapters = answer(library, "listChapters", {})
    assert.deepEqual(chapters, book.listChapters())
    assert.deepEqual(answer(library, "getBook", {}), book.getBook())
    const first = book.listChapters()[0]
    assert.ok(first)
    assert.deepEqual(answer(library, "listSegments", { chapterId: first.id }), book.listSegments(first.id))

    const refused = (name: string, params: unknown, status: number) =>
      assert.throws(() => answer(library, name, params), (e) => e instanceof RequestError && e.status === status, `${name} ${JSON.stringify(params)}`)
    refused("listSegments", { chapterId: "1" }, 400)
    refused("listSegments", { chapterId: 1.5 }, 400)
    refused("listSegments", {}, 400)
    refused("listSegments", null, 400)
    refused("getBook", { extra: 1 }, 400)
    refused("dropEverything", {}, 404)
    refused("toString", {}, 404)
    refused("listSegments", { chapterId: 999_999_999 }, 404)
    // a save from the page says which version it saw; one that does not is not taken
    refused("updateSegment", { id: 1, patch: { status: "draft" } }, 400)
    refused("updateSegment", { id: 1, patch: { nonsense: 1 }, expectVersion: 0 }, 400)
    refused("undo", { extra: 1 }, 400)
    // the AI rules are read; a change of them goes to their command; what readers will read is never let unasked
    assert.deepEqual(answer(library, "getAiRules", {}), book.aiRules())
    refused("setAiRules", { draft: "auto" }, 400)
    refused("setAiRules", {}, 400)
    // the schedule is read; a change of it goes to its command, which refuses one that sets nothing
    assert.deepEqual(answer(library, "getSchedule", {}), book.schedule())
    refused("setSchedule", { deadline: "soon" }, 400)
    refused("setSchedule", {}, 400)
    // the work items are read; one is added only as the page may say it, and only the way back takes one away
    assert.deepEqual(answer(library, "listWorkItems", {}), book.workItems())
    const cycle = answer(library, "getCycle", {}) as Cycle
    assert.deepEqual(cycle, book.cycle(cycle.today))
    refused("addWorkItem", { kind: "draft", chapterId: first.id, startId: null, week: "2026-12-29" }, 400)
    refused("addWorkItem", { id: 1, kind: "draft", chapterId: first.id, startId: null, week: null }, 400)
    refused("unaddWorkItem", { id: 1 }, 404)
    // the wiki's inbox: a change goes to its command; what Claude finds is not the page's to add
    refused("dropInbox", { id: 999_999_999, resolution: "dropped" }, 404)
    refused("addInboxFinding", {}, 404)
    refused("matchInbox", { id: 999_999_999 }, 404)
    refused("takeInbox", { id: 999_999_999, into: { to: "fact", factId: 1 } }, 404)
    // Triage: what came in is read, with its evidence; a change goes to its command, and only the way back takes one away
    assert.deepEqual(answer(library, "listTriage", {}), book.triage())
    assert.deepEqual(answer(library, "usesOf", { words: " the " }), book.usesOf("the"))
    assert.deepEqual(answer(library, "earlierTranslations", { segmentId: 1 }), book.earlierTranslations(1))
    refused("usesOf", { words: " " }, 400)
    refused("earlierTranslations", { segmentId: 999_999_999 }, 404)
    refused("keepIssue", { kind: "check", segmentId: 1, ref: "inspector", version: 1 }, 400)
    refused("keepIssue", { kind: "note", ref: "note:999999999" }, 404)
    refused("reopenIssue", { id: 999_999_999 }, 404)
    refused("unkeepIssue", { id: 1 }, 404)
    refused("reopenSourceChange", { id: 999_999_999 }, 404)
    // proposals: the page takes, turns down and opens again; proposing is Claude's and the editor's, not the page's
    refused("getProposal", { id: 999_999_999 }, 404)
    refused("acceptProposal", { id: 999_999_999 }, 404)
    refused("acceptProposal", { id: 1, edited: 3 }, 400)
    refused("rejectProposal", { id: 999_999_999 }, 404)
    refused("reopenProposal", { id: 999_999_999 }, 404)
    refused("propose", { target: "note", noteId: 1, was: null, after: "x", origin: "chat" }, 404)
    refused("unacceptProposal", { id: 1 }, 404)
    // the app's settings: only the ones there are, each as it may be; saving them changes nothing of the book
    refused("getSettings", { claudeWidth: 1 }, 400)
    refused("saveSettings", { claudeWidth: 0 }, 400)
    refused("saveSettings", { claudeWidth: 400.5 }, 400)
    refused("saveSettings", { claudeWidth: "400" }, 400)
    refused("saveSettings", { width: 400 }, 400)
    refused("saveSettings", { theme: "dark" }, 400)
    const revision = writer.revision()
    assert.deepEqual(answer(library, "getSettings", {}), NOTHING_SET)
    assert.deepEqual(answer(library, "saveSettings", { claudeWidth: 400 }), { ...NOTHING_SET, claudeWidth: 400 })
    assert.deepEqual(answer(library, "saveSettings", {}), { ...NOTHING_SET, claudeWidth: 400 })
    assert.deepEqual(answer(library, "getSettings", {}), { ...NOTHING_SET, claudeWidth: 400 })
    assert.equal(writer.revision(), revision)
    // a change to the glossary says what it saw
    refused("setGlossaryTerm", { term: "x", translation: "", aliases: "", kind: "other" }, 400)
    refused("setGlossaryTerm", { term: "x", translation: "", aliases: "", kind: "animal", was: null }, 400)
    refused("setGlossaryTerm", { bookId: 1, term: "x", translation: "", aliases: "", kind: "other", was: null }, 400)
    refused("removeGlossaryTerm", { term: "x" }, 400)
    refused("removeGlossaryTerm", { term: "x", was: null }, 400)
    refused("removeGlossaryWord", { bookId: 1, term: "x" }, 404)
    assert.deepEqual(answer(library, "listGlossary", {}), book.glossaryInBook())
    // a note's place is words the page sees, never an anchor it made; and a change says what it saw
    const anchor = { exact: "x", prefix: "", suffix: "", start: 0, end: 1 }
    refused("addNote", { segmentId: 1, anchor, body: "x" }, 400)
    refused("addNote", { segmentId: 1, at: { start: 0, end: 1 }, body: "x" }, 400)
    refused("addNote", { id: 1, segmentId: 1, anchor: null, body: "x", createdAt: "now" }, 400)
    refused("setNote", { id: 1, body: "x" }, 404)
    refused("setNoteBody", { id: 1, body: "x" }, 400)
    refused("placeNote", { id: 1, at: null }, 400)
    refused("placeNote", { id: 1, at: anchor, was: null }, 400)
    refused("deleteNote", { id: Number(sql.prepare("SELECT id FROM note WHERE kind = 'translator' LIMIT 1").get()?.id) }, 400)
    refused("linkNote", { id: 1 }, 400)
    refused("setNoteAnchor", { noteId: 1, segmentId: 1, anchored: false }, 404)
    refused("listNotes", {}, 400)
    assert.deepEqual(answer(library, "listNotes", { chapterId: first.id }), book.listNotes(first.id))
    assert.deepEqual(answer(library, "listUnlinkedNotes", {}), book.listUnlinkedNotes())
    // Claude's changes are named by tool call ids, and by nothing that is not one
    refused("undoAgent", {}, 400)
    refused("undoAgent", { toolUseIds: "toolu_1" }, 400)
    refused("undoAgent", { toolUseIds: ["toolu_1", "' OR 1=1 --"] }, 400)
    refused("undoAgent", { toolUseIds: [7] }, 400)
    refused("segmentVersions", { ids: ["1"] }, 400)
    assert.deepEqual(answer(library, "segmentVersions", { ids: [] }), {})
    const one = book.listSegments(first.id)[0]!
    assert.deepEqual(answer(library, "segmentVersions", { ids: [one.id, 999_999] }), { [one.id]: one.version }, "one not there has none")
    refused("agentChanges", { toolUseIds: ["x".repeat(101)] }, 400)
    assert.deepEqual(answer(library, "agentChanges", { toolUseIds: ["toolu_nobody"] }), [])
    assert.deepEqual(answer(library, "undoAgent", { toolUseIds: ["toolu_nobody"] }), [])
    assert.equal(writer.revision(), 0, "nothing was written")
  })

  test("the glossary: every term by its name, and in how many paragraphs of the source it is, and where first", () => {
    const rows = sql.prepare("SELECT term, translation, aliases, kind FROM glossary ORDER BY term COLLATE NOCASE").all()
    assert.deepEqual(book.listGlossary(), rows.map((r) => ({ term: r.term, translation: r.translation, aliases: r.aliases ?? "", kind: r.kind })))
    const sources = sql.prepare("SELECT s.id, s.chapter_id, s.source_text FROM segment s JOIN chapter c ON c.id = s.chapter_id ORDER BY c.idx, s.idx").all()
    const listed = book.glossaryInBook()
    assert.deepEqual(listed.map(({ mentions: _m, first: _f, ...entry }) => entry), book.listGlossary())
    for (const entry of listed) {
      const in_ = sources.filter((s) => termPattern(entry.term).test(String(s.source_text)))
      assert.equal(entry.mentions, in_.length, entry.term)
      assert.deepEqual(entry.first, in_[0] ? { segmentId: in_[0].id, chapterId: in_[0].chapter_id } : null, entry.term)
    }
    assert.ok(listed.some((e) => e.mentions > 5))
  })

  test("the notes of a chapter: every note of the book is in one, as the database has it, in the order of the text", ofTheRealBook, () => {
    const anchor = (r: Record<string, unknown>, side: string) =>
      r[`${side}_exact`] === null ? null : { exact: r[`${side}_exact`], prefix: r[`${side}_prefix`], suffix: r[`${side}_suffix`], start: r[`${side}_start`], end: r[`${side}_end`] }
    const listed = book.listChapters().flatMap((c) => {
      const notes = book.listNotes(c.id)
      const order = new Map(book.listSegments(c.id).map((s) => [s.id, s.idx]))
      const places = notes.map((note) => [order.get(note.segmentId)!, note.sourceAnchor?.start ?? Infinity] as const)
      for (const [i, [idx, start]] of places.entries()) if (i) assert.ok(places[i - 1]![0] < idx || (places[i - 1]![0] === idx && places[i - 1]![1] <= start), "in the order of the text")
      return notes
    })
    const rows = sql.prepare("SELECT * FROM note ORDER BY id").all()
    assert.ok(rows.length > 100)
    assert.deepEqual([...listed].sort((a, b) => a.id - b.id), rows.map((r) => ({
      id: r.id, segmentId: r.segment_id, kind: r.kind, sourceAnchor: anchor(r, "src"), targetAnchor: anchor(r, "tgt"),
      bodySource: r.body_source, body: r.body_target, linked: r.anchored === 1, page: r.orig_page || null, quote: r.orig_quote,
    })))
    assert.throws(() => book.listNotes(999_999_999), (e) => e instanceof RequestError && e.status === 404)
    assert.deepEqual(book.listUnlinkedNotes().map((note) => note.id).sort((a, b) => a - b), rows.filter((r) => r.anchored === 0).map((r) => r.id))
  })

  test("the notes placed in a paragraph's translation: which, and the words each is placed at", ofTheRealBook, () => {
    const rows = sql.prepare("SELECT id, segment_id, kind, tgt_exact FROM note WHERE tgt_exact IS NOT NULL ORDER BY segment_id, id").all()
    assert.ok(rows.length > 10, "the copy has notes placed in translations")
    const bySegment = new Map<number, unknown[]>()
    for (const r of rows) bySegment.set(Number(r.segment_id), [...(bySegment.get(Number(r.segment_id)) ?? []), { id: r.id, kind: r.kind, quote: r.tgt_exact }])
    for (const [id, notes] of bySegment) assert.deepEqual(book.placedNotes(id), notes)
    const without = Number(sql.prepare("SELECT segment_id FROM note GROUP BY segment_id HAVING count(tgt_exact) = 0 LIMIT 1").get()?.segment_id)
    assert.deepEqual(book.placedNotes(without), [], "a note that is not placed in the translation is not one of them")
  })

  test("reading leaves the file as it was", () => {
    assert.equal(sha(COPY), shaBefore)
    // a WAL database has its -wal and -shm beside it while it is open; a rollback journal would mean a write
    assert.ok(!existsSync(`${COPY}-journal`), "no rollback journal appears beside the database")
  })
})

describe("databases that are not as the contract says", () => {
  let dir: string
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-book-")) })
  after(() => rmSync(dir, { recursive: true, force: true }))

  /** A book with one chapter and the paragraphs given, at this app's version. */
  const make = (name: string, docs: { source: string; target?: string }[]) =>
    newBook(join(dir, name), (db) => {
      db.exec("INSERT INTO chapter(id, book_id, idx, title) VALUES (1, 1, 0, 'One')")
      const insert = db.prepare("INSERT INTO segment(chapter_id, idx, page_start, page_end, source_doc, source_text, target_doc, target_text, status) VALUES (1, ?, 1, 1, ?, 'x', ?, ?, ?)")
      docs.forEach((d, i) => insert.run(i, d.source, d.target ?? null, d.target ? "y" : null, d.target ? "draft" : "untranslated"))
    })

  test("a missing file is said plainly", () => {
    const path = join(dir, "missing.db")
    assert.throws(() => openBook(path), (e) => e instanceof Error && e.message.includes(path))
    assert.ok(!existsSync(path), "opening does not create the file")
  })

  test("a database without paragraph versions is refused", () => {
    const path = join(dir, "old.db")
    const db = new DatabaseSync(path)
    db.exec("CREATE TABLE segment (id INTEGER PRIMARY KEY, chapter_id INTEGER, idx INTEGER)")
    db.close()
    assert.throws(() => openBook(path), /version/)
  })

  test("a book of another version is refused: not yet migrated, or from a newer fitz", () => {
    for (const version of [0, LATEST + 1]) {
      const path = join(dir, `v${version}.db`)
      const db = new DatabaseSync(path)
      db.exec(SCHEMA)
      db.exec(`PRAGMA user_version = ${version}`)
      db.exec("INSERT INTO book(id, title, source_pdf) VALUES (1, 'A Book', '/nowhere.pdf')")
      db.close()
      assert.throws(() => openBook(path), new RegExp(`book version ${version}`))
    }
  })

  test("a book with no book row is refused", () => {
    const path = join(dir, "empty.db")
    const db = new DatabaseSync(path)
    db.exec(SCHEMA)
    db.exec(`PRAGMA user_version = ${LATEST}`)
    db.close()
    assert.throws(() => openBook(path), /no book/)
  })

  test("italic in a paragraph is passed on as it is", async () => {
    const book = openBook(await make("italic.db", [{ source: pm("Moby-Dick", [{ type: "italic" }]) }]))
    try {
      const [s] = book.listSegments(1)
      assert.deepEqual(s?.sourceDoc.content[0]?.content?.[0], { type: "text", text: "Moby-Dick", marks: [{ type: "italic" }] })
      assert.deepEqual(book.listChapters()[0], { id: 1, idx: 0, title: "One", startPage: null, segmentCount: 1, translatedCount: 0, confirmedCount: 0, verifiedCount: 0, sourceChangedCount: 0 })
    } finally {
      book.close()
    }
  })

  test("a paragraph that is not doc → paragraph → text is an error, not a guess", async () => {
    const heading = JSON.stringify({ type: "doc", content: [{ type: "heading", content: [{ type: "text", text: "x" }] }] })
    for (const [name, docs] of [
      ["node.db", [{ source: heading }]],
      ["json.db", [{ source: "not json" }]],
      ["target.db", [{ source: pm("x"), target: heading }]],
    ] as const) {
      const book = openBook(await make(name, [...docs]))
      try {
        assert.throws(() => book.listSegments(1), (e) => e instanceof Error && !(e instanceof RequestError) && /paragraph 1/.test(e.message), name)
      } finally {
        book.close()
      }
    }
  })
})
