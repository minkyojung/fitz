// The notes' commands: a translator's note added and taken away, a note's words and its place, an author's note tied
// to its paragraph — each a change that can be taken back.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { RequestError } from "./book.ts"
import { openWriter, type By } from "./commands.ts"
import { newBook } from "./testing.ts"

const CLAUDE: By = { actor: "agent", toolUseId: "toolu_test" }
const refused = (status: number, message?: RegExp) => (e: unknown) => e instanceof RequestError && e.status === status && (!message || message.test(e.message))
const docOf = (...blocks: string[]) => ({ type: "doc", content: blocks.map((text) => ({ type: "paragraph", content: text ? [{ type: "text", text }] : [] })) })

describe("the notes' commands", () => {
  let dir: string
  let n = 0
  const open: { close: () => void }[] = []
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-notes-")) })
  after(() => {
    for (const o of open) o.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const TWO = "항구는 먼저 깨어났다.\n등불은 꺼져 있었다."
  /** Four paragraphs: ¶2 translated in two blocks, with an author's note (11, not translated, not placed) and a
   *  translator's (12); ¶3 with an author's note nobody could tie to its paragraph (13). */
  const fixture = async () => {
    const path = await newBook(join(dir, `book-${n++}.db`), (db) => {
      db.exec("INSERT INTO chapter(id, book_id, idx, title) VALUES (1, 1, 0, 'One')")
      const segment = db.prepare("INSERT INTO segment(id, chapter_id, idx, page_start, page_end, source_doc, source_text, target_doc, target_text, status) VALUES (?, 1, ?, 1, 1, ?, ?, ?, ?, ?)")
      const texts = ["alpha one", "beta two three", "gamma four", "delta five"]
      texts.forEach((t, i) => segment.run(i + 1, i, JSON.stringify(docOf(t)), t, i === 1 ? JSON.stringify(docOf(...TWO.split("\n"))) : null, i === 1 ? TWO : null, i === 1 ? "draft" : "untranslated"))
      db.exec("INSERT INTO note(id, segment_id, kind, src_exact, src_prefix, src_suffix, src_start, src_end, orig_page, orig_quote, body_source, anchored, created_at) VALUES (11, 2, 'author', 'two', 'beta ', ' three', 5, 8, 9, 'two', 'See there.', 1, '2026-01-01 00:00:00')")
      db.exec("INSERT INTO note(id, segment_id, kind, tgt_exact, tgt_prefix, tgt_suffix, tgt_start, tgt_end, body_target, anchored, created_at) VALUES (12, 2, 'translator', '항구', '', '는 먼저 깨어났다.\n등불은 꺼져 있었다.', 0, 2, '배가 드나드는 곳', 1, '2026-01-02 00:00:00')")
      db.exec("INSERT INTO note(id, segment_id, kind, orig_quote, body_source, anchored, created_at) VALUES (13, 3, 'author', 'five', 'Nobody knows.', 0, '2026-01-03 00:00:00')")
    })
    const writer = openWriter(path)
    const sql = new DatabaseSync(path, { readOnly: true })
    open.push(writer, sql)
    const note = (id: number) => {
      const r = sql.prepare("SELECT * FROM note WHERE id = ?").get(id)
      return r ? { ...r } : null
    }
    const notes = () => sql.prepare("SELECT * FROM note ORDER BY id").all().map((r) => ({ ...r }))
    const ops = () => sql.prepare("SELECT name, params, inverse_name, inverse_params, segment_ids, actor FROM ops ORDER BY id").all().map((r) => ({ ...r, params: JSON.parse(String(r.params)), inverse_params: JSON.parse(String(r.inverse_params)) }))
    const version = (id: number) => Number(sql.prepare("SELECT version FROM segment WHERE id = ?").get(id)?.version)
    /** Words of a paragraph's translation, as a page names them: where they are, at the version it sees. */
    const at = (id: number, words: string) => {
      const text = String(sql.prepare("SELECT target_text FROM segment WHERE id = ?").get(id)?.target_text)
      const start = text.indexOf(words)
      assert.ok(start >= 0, words)
      return { start, end: start + words.length, expectVersion: version(id) }
    }
    const run = (name: string, params: Record<string, unknown>, by?: By) => writer.execute(name, params, by) as { id: number } | null
    return { path, writer, sql, note, notes, ops, version, at, run }
  }

  // --- a translator's note

  test("a translator's note is added at words of the translation, undone and done again as the same note", async () => {
    const { writer, note, notes, at, run, version } = await fixture()
    const before = notes()
    const was = version(2)
    const added = run("addNote", { segmentId: 2, at: at(2, "등불"), body: " 기름을 태우는 등 " })!
    assert.deepEqual(added, { id: 14 })
    const row = note(14)!
    assert.deepEqual(
      { ...row, created_at: "" },
      { ...note(12), id: 14, body_target: "기름을 태우는 등", tgt_exact: "등불", tgt_prefix: "항구는 먼저 깨어났다.\n", tgt_suffix: "은 꺼져 있었다.", tgt_start: 13, tgt_end: 15, created_at: "" },
    )
    assert.match(String(row.created_at), /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/)
    assert.equal(version(2), was, "the paragraph's text did not change")
    writer.undo()
    assert.deepEqual(notes(), before)
    writer.redo()
    assert.deepEqual(note(14), row, "the same note, made when it was")
  })

  test("the blanks at the ends of the words chosen are not part of them", async () => {
    const { note, run, version } = await fixture()
    const start = TWO.indexOf(" 먼저 ")
    run("addNote", { segmentId: 2, at: { start, end: start + 4, expectVersion: version(2) }, body: "가" })
    assert.deepEqual([note(14)?.tgt_exact, note(14)?.tgt_start, note(14)?.tgt_end], ["먼저", start + 1, start + 3])
  })

  test("a place that is not some words of one block, as the page sees it, is refused; nothing is written", async () => {
    const { notes, ops, at, run, version } = await fixture()
    const before = notes()
    const v = version(2)
    const end = TWO.length
    for (const [place, status, message] of [
      [{ start: 0, end: 2, expectVersion: v - 1 }, 409, /changed since it was read/],
      [{ start: 2, end: 2, expectVersion: v }, 400, /words/],
      [{ start: 4, end: 2, expectVersion: v }, 400, /words/],
      [{ start: -1, end: 2, expectVersion: v }, 400, /words/],
      [{ start: end - 1, end: end + 1, expectVersion: v }, 400, /words/],
      [{ start: 3, end: 4, expectVersion: v }, 400, /words/], // a blank alone
      [{ start: 10, end: 14, expectVersion: v }, 400, /one block/],
      [{ start: 0, end: 2 }, 400, /expectVersion/],
    ] as [object, number, RegExp][])
      assert.throws(() => run("addNote", { segmentId: 2, at: place, body: "가" }), refused(status, message), JSON.stringify(place))
    assert.throws(() => run("addNote", { segmentId: 1, at: { start: 0, end: 1, expectVersion: version(1) }, body: "가" }), refused(400, /no translation/))
    assert.throws(() => run("addNote", { segmentId: 99, at: at(2, "등불"), body: "가" }), refused(404))
    for (const body of ["", "  \n ", "가".repeat(10_001)]) assert.throws(() => run("addNote", { segmentId: 2, at: at(2, "등불"), body }), refused(400), "body")
    assert.throws(() => run("addNote", { segmentId: 2, body: "가" }), refused(400), "with no place")
    assert.deepEqual([notes(), ops()], [before, []])
  })

  test("a translator's note is taken away, and undo brings it back as it was", async () => {
    const { writer, notes, note, run } = await fixture()
    const before = notes()
    assert.equal(run("deleteNote", { id: 12, was: "배가 드나드는 곳" }), null)
    assert.equal(note(12), null)
    writer.undo()
    assert.deepEqual(notes(), before)
    writer.redo()
    assert.equal(note(12), null)
  })

  test("an author's note is the book's: it is not taken away; nor is one that is not there, or that changed unseen", async () => {
    const { notes, ops, run } = await fixture()
    const before = notes()
    assert.throws(() => run("deleteNote", { id: 11, was: null }), refused(400, /author/))
    assert.throws(() => run("deleteNote", { id: 99 }), refused(404, /note 99 not found/))
    assert.throws(() => run("deleteNote", { id: 12, was: "다른 말" }), refused(409, /changed since it was read/))
    assert.deepEqual([notes(), ops()], [before, []])
  })

  test("a note's number is not used again: one taken away can be brought back after Claude has added another", async () => {
    const { writer, note, at, run } = await fixture()
    const mine = run("addNote", { segmentId: 2, at: at(2, "등불"), body: "내 것" })!.id
    run("deleteNote", { id: mine })
    const claudes = run("addNote", { segmentId: 2, at: at(2, "깨어났다"), body: "Claude의 것" }, CLAUDE)!.id
    assert.notEqual(claudes, mine)
    assert.equal(writer.undo()?.name, "deleteNote")
    assert.equal(note(mine)?.body_target, "내 것")
    assert.equal(note(claudes)?.body_target, "Claude의 것")
    assert.equal(writer.undo()?.name, "addNote")
    assert.equal(writer.redo()?.name, "addNote")
    assert.equal(note(mine)?.body_target, "내 것")
  })

  // --- its words and its place

  test("an author's note is translated, and undo takes the first translation back to none", async () => {
    const { writer, notes, note, run } = await fixture()
    const before = notes()
    assert.deepEqual(run("setNote", { id: 11, body: " 저기를 보라. ", was: { body: null } }), { id: 11 })
    assert.deepEqual(note(11), { ...before[0], body_target: "저기를 보라." }, "and nothing else of it")
    writer.undo() // the prototype's undo left it: "none" was read as "not changed"
    assert.deepEqual(notes(), before)
    writer.redo()
    assert.equal(note(11)?.body_target, "저기를 보라.")
    run("setNote", { id: 11, body: "  " })
    assert.equal(note(11)?.body_target, null, "cleared, it has none, as it had at first")
    writer.undo()
    assert.equal(note(11)?.body_target, "저기를 보라.")
  })

  test("a translator's note is rewritten; it cannot be emptied, only taken away", async () => {
    const { writer, note, run } = await fixture()
    run("setNote", { id: 12, body: "배가 닿는 곳", was: { body: "배가 드나드는 곳" } })
    assert.equal(note(12)?.body_target, "배가 닿는 곳")
    assert.throws(() => run("setNote", { id: 12, body: " " }), refused(400, /cannot be empty/))
    assert.throws(() => run("setNote", { id: 12, body: null }), refused(400, /cannot be empty/))
    writer.undo()
    assert.equal(note(12)?.body_target, "배가 드나드는 곳")
  })

  test("a note is placed at words of the translation, moved, and unplaced; its words stay as they are", async () => {
    const { writer, notes, note, at, run } = await fixture()
    const before = notes()
    run("setNote", { id: 11, at: at(2, "등불"), was: { quote: null } })
    assert.deepEqual(note(11), { ...before[0], tgt_exact: "등불", tgt_prefix: "항구는 먼저 깨어났다.\n", tgt_suffix: "은 꺼져 있었다.", tgt_start: 13, tgt_end: 15 })
    run("setNote", { id: 11, at: at(2, "깨어났다"), was: { quote: "등불" } })
    assert.equal(note(11)?.tgt_exact, "깨어났다")
    run("setNote", { id: 11, at: null, was: { quote: "깨어났다" } })
    assert.deepEqual(note(11), before[0], "unplaced, it is as it was before")
    for (const quote of ["깨어났다", "등불", null]) {
      writer.undo()
      assert.equal(note(11)?.tgt_exact, quote)
    }
    assert.deepEqual(notes(), before)
  })

  test("the words and the place are each their own: what was not seen of one does not stand in the other's way", async () => {
    const { note, notes, ops, at, run } = await fixture()
    run("setNote", { id: 11, at: at(2, "등불") }, CLAUDE)
    run("setNote", { id: 11, body: "저기를 보라.", was: { body: null } })
    assert.deepEqual([note(11)?.tgt_exact, note(11)?.body_target], ["등불", "저기를 보라."])
    const now = [notes(), ops().length]
    assert.throws(() => run("setNote", { id: 11, body: "여기를 보라.", was: { body: null } }), refused(409, /note.*changed since it was read/))
    assert.throws(() => run("setNote", { id: 11, at: at(2, "깨어났다"), was: { quote: null } }), refused(409, /changed since it was read/))
    assert.deepEqual([notes(), ops().length], now)
  })

  test("a save that changes nothing is not a change; one that asks for nothing is refused", async () => {
    const { ops, at, run } = await fixture()
    run("setNote", { id: 12, body: "배가 드나드는 곳 " })
    run("setNote", { id: 11, body: "" })
    run("setNote", { id: 12, at: at(2, "항구") })
    run("setNote", { id: 11, at: null })
    assert.deepEqual(ops(), [])
    assert.throws(() => run("setNote", { id: 12 }), refused(400))
    assert.throws(() => run("setNote", { id: 99, body: "가" }), refused(404))
    assert.throws(() => run("setNote", { id: 12, body: "가", kind: "author" }), refused(400))
  })

  test("a place is the words: the translation changed, the note keeps them, and they are looked for where they are now", async () => {
    const { writer, note, at, run } = await fixture()
    run("setNote", { id: 11, at: at(2, "등불") })
    const placed = note(11)
    writer.execute("updateSegment", { id: 2, targetDoc: docOf("그날 항구는 먼저 깨어났다.", "등불은 꺼져 있었다.") })
    assert.deepEqual(note(11), placed)
    // undo of the note's place does not mind that the paragraph changed since; nor the other way about
    writer.execute("updateSegment", { id: 2, targetDoc: docOf("다른 글") }, CLAUDE)
    assert.equal(writer.undoAgent(["toolu_test"]).length, 1)
    writer.undo()
    writer.execute("updateSegment", { id: 2, targetDoc: docOf("또 다른 글") }, CLAUDE)
    assert.equal(writer.undo()?.name, "setNote")
    assert.equal(note(11)?.tgt_exact, null)
  })

  // --- an author's note tied to its paragraph

  test("an author's note nobody could place is tied to its paragraph, and undo unties it", async () => {
    const { writer, notes, note, run } = await fixture()
    const before = notes()
    assert.deepEqual(run("setNoteAnchor", { noteId: 13, segmentId: 4, anchored: true }), { id: 13 })
    assert.deepEqual(note(13), { ...before[2], segment_id: 4, anchored: 1 })
    writer.undo()
    assert.deepEqual(notes(), before)
    writer.redo()
    assert.deepEqual([note(13)?.segment_id, note(13)?.anchored], [4, 1])
  })

  test("a note that is tied already is not tied to another paragraph; nor one to a paragraph that is not there", async () => {
    const { notes, ops, run } = await fixture()
    const before = notes()
    assert.throws(() => run("setNoteAnchor", { noteId: 11, segmentId: 4, anchored: true }), refused(409, /already/))
    assert.throws(() => run("setNoteAnchor", { noteId: 12, segmentId: 4, anchored: true }), refused(409, /already/))
    assert.throws(() => run("setNoteAnchor", { noteId: 13, segmentId: 99, anchored: true }), refused(404))
    assert.throws(() => run("setNoteAnchor", { noteId: 99, segmentId: 4, anchored: true }), refused(404))
    assert.deepEqual([notes(), ops()], [before, []])
  })

  // --- the log, undo, and the paragraphs' own changes

  test("the log rows are the prototype's: the command with the anchor as it was made, its inverse, the paragraph", async () => {
    const { ops, at, run, note } = await fixture()
    run("addNote", { segmentId: 2, at: at(2, "등불"), body: "등" })
    run("setNote", { id: 11, body: "저기를 보라.", was: { body: null } })
    run("setNoteAnchor", { noteId: 13, segmentId: 4, anchored: true }, CLAUDE)
    run("deleteNote", { id: 14, was: "등" })
    const anchor = { exact: "등불", prefix: "항구는 먼저 깨어났다.\n", suffix: "은 꺼져 있었다.", start: 13, end: 15 }
    const createdAt = ops()[0]!.params.createdAt
    assert.match(createdAt, /^\d{4}-/)
    assert.deepEqual(ops(), [
      { name: "addNote", params: { id: 14, segmentId: 2, anchor, body: "등", createdAt }, inverse_name: "deleteNote", inverse_params: { id: 14 }, segment_ids: "[2]", actor: "translator" },
      { name: "setNote", params: { id: 11, body: "저기를 보라.", targetAnchor: null }, inverse_name: "setNote", inverse_params: { id: 11, body: null, targetAnchor: null }, segment_ids: "[2]", actor: "translator" },
      { name: "setNoteAnchor", params: { noteId: 13, segmentId: 4, anchored: true }, inverse_name: "setNoteAnchor", inverse_params: { noteId: 13, segmentId: 3, anchored: false }, segment_ids: "[4,3]", actor: "agent" },
      { name: "deleteNote", params: { id: 14 }, inverse_name: "addNote", inverse_params: { id: 14, segmentId: 2, anchor, body: "등", createdAt }, segment_ids: "[2]", actor: "translator" },
    ])
    assert.equal(note(14), null)
  })

  test("undo is refused over a later change to the same note; another note, or the paragraph, is not in its way", async () => {
    const { writer, note, at, run } = await fixture()
    run("setNote", { id: 11, body: "저기를 보라." })
    run("setNote", { id: 12, body: "다른 주석" }, CLAUDE)
    writer.execute("updateSegment", { id: 2, status: "reviewed" }, CLAUDE)
    assert.equal(writer.undo()?.name, "setNote")
    writer.redo()
    run("setNote", { id: 11, at: at(2, "등불") }, CLAUDE)
    assert.throws(() => writer.undo(), refused(409, /^Claude changed the note after this$/))
    assert.equal(note(11)?.body_target, "저기를 보라.")
  })

  test("a paragraph joined to the one before takes its notes with it, undone gives them back, and theirs can be undone then", async () => {
    const { writer, notes, note, at, run } = await fixture()
    const id = run("addNote", { segmentId: 2, at: at(2, "등불"), body: "등" })!.id
    run("setNote", { id: 11, body: "저기를 보라." })
    const before = notes()
    writer.execute("mergeWithNext", { id: 1 })
    assert.deepEqual([11, 12, id].map((x) => note(x)?.segment_id), [1, 1, 1])
    writer.undo()
    assert.deepEqual(notes(), before)
    writer.undo()
    writer.undo()
    assert.deepEqual([note(11)?.body_target, note(id)], [null, null])
  })

  test("a note Claude added to a joined paragraph is not lost when the joining is undone: it stays with the first", async () => {
    const { writer, note, run, version } = await fixture()
    writer.execute("mergeWithNext", { id: 2 })
    const id = run("addNote", { segmentId: 2, at: { start: 13, end: 15, expectVersion: version(2) }, body: "등" }, CLAUDE)!.id
    assert.equal(writer.undo()?.name, "mergeWithNext")
    assert.deepEqual([note(id)?.segment_id, note(id)?.tgt_exact, note(13)?.segment_id], [2, "등불", 3])
    assert.equal(writer.undoAgent(["toolu_test"]).length, 1)
    assert.equal(note(id), null)
  })

  test("a note taken back by its tool call after its paragraph was joined to another, and the joining undone after that", async () => {
    const { writer, note, notes, at, run } = await fixture()
    const before = notes()
    const id = run("addNote", { segmentId: 2, at: at(2, "등불"), body: "등" }, CLAUDE)!.id
    writer.execute("mergeWithNext", { id: 1 })
    assert.equal(note(id)?.segment_id, 1)
    assert.equal(writer.undoAgent(["toolu_test"]).length, 1)
    assert.equal(writer.undo()?.name, "mergeWithNext")
    assert.deepEqual(notes(), before)
  })

  test("a paragraph with a note is not deleted by undoing its insertion: the reason is said, and nothing is lost", async () => {
    const { writer, sql, notes, run } = await fixture()
    const inserted = (writer.execute("insertSegment", { chapterId: 1, afterIdx: 3, kind: "caption", text: "a caption", pageNo: 1 }) as { id: number }).id
    run("setNoteAnchor", { noteId: 13, segmentId: inserted, anchored: true }, CLAUDE)
    const before = notes()
    assert.throws(() => writer.undo(), refused(400, /note/))
    assert.deepEqual(notes(), before)
    assert.ok(sql.prepare("SELECT 1 FROM segment WHERE id = ?").get(inserted))
  })
})
