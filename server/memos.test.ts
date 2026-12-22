// The memos' commands: a memo put on some words of the source or the translation, its words, kind, status and whom it
// is for changed, and taken away — each a change that can be taken back (docs/understanding.md §2.2).
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { openBook, RequestError } from "./book.ts"
import { openWriter } from "./commands.ts"
import { newBook } from "./testing.ts"

const refused = (status: number, message?: RegExp) => (e: unknown) => e instanceof RequestError && e.status === status && (!message || message.test(e.message))
const docOf = (...blocks: string[]) => ({ type: "doc", content: blocks.map((text) => ({ type: "paragraph", content: text ? [{ type: "text", text }] : [] })) })

describe("the memos' commands", () => {
  let dir: string
  let n = 0
  const open: { close: () => void }[] = []
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-memos-")) })
  after(() => {
    for (const o of open) o.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const TWO = "항구는 먼저 깨어났다.\n등불은 꺼져 있었다."
  /** Three paragraphs, ¶2 translated in two blocks. One memo from before this app (a comment of the prototype's, 5): on
   *  the source of ¶1, of no kind, the translator's own. */
  const fixture = async () => {
    const path = await newBook(join(dir, `book-${n++}.db`), (db) => {
      db.exec("INSERT INTO chapter(id, book_id, idx, title) VALUES (1, 1, 0, 'One')")
      const segment = db.prepare("INSERT INTO segment(id, chapter_id, idx, page_start, page_end, source_doc, source_text, target_doc, target_text, status) VALUES (?, 1, ?, 1, 1, ?, ?, ?, ?, ?)")
      const texts = ["alpha one", "beta two three", "gamma four"]
      texts.forEach((t, i) => segment.run(i + 1, i, JSON.stringify(docOf(t)), t, i === 1 ? JSON.stringify(docOf(...TWO.split("\n"))) : null, i === 1 ? TWO : null, i === 1 ? "draft" : "untranslated"))
      db.exec("INSERT INTO comment(id, segment_id, side, src_exact, src_prefix, src_suffix, src_start, src_end, body, resolved, created_at) VALUES (5, 1, 'source', 'one', 'alpha ', '', 6, 9, '무슨 뜻일까', 0, '2026-01-01 00:00:00')")
    })
    const writer = openWriter(path)
    const sql = new DatabaseSync(path, { readOnly: true })
    const book = openBook(path)
    open.push(writer, sql, book)
    const memo = (id: number) => {
      const r = sql.prepare("SELECT * FROM comment WHERE id = ?").get(id)
      return r ? { ...r } : null
    }
    const memos = () => sql.prepare("SELECT * FROM comment ORDER BY id").all().map((r) => ({ ...r }))
    const ops = () => sql.prepare("SELECT name, segment_ids FROM ops ORDER BY id").all().map((r) => ({ ...r }))
    const version = (id: number) => Number(sql.prepare("SELECT version FROM segment WHERE id = ?").get(id)?.version)
    /** Words of a paragraph's source or translation, as a page names them: where they are, at the version it sees. */
    const at = (id: number, side: "source" | "target", words: string) => {
      const text = String(sql.prepare(`SELECT ${side}_text t FROM segment WHERE id = ?`).get(id)?.t)
      const start = text.indexOf(words)
      assert.ok(start >= 0, words)
      return { start, end: start + words.length, expectVersion: version(id) }
    }
    const run = (name: string, params: Record<string, unknown>) => writer.execute(name, params) as { id: number } | null
    return { writer, book, memo, memos, ops, version, at, run }
  }

  test("a memo is put on words of the translation or of the source, undone and done again as the same memo", async () => {
    const { writer, memo, memos, at, run, version } = await fixture()
    const before = memos()
    const was = version(2)
    assert.deepEqual(run("addMemo", { segmentId: 2, side: "target", at: at(2, "target", "등불"), body: " 가스등일 수도 ", kind: "meaning", external: true }), { id: 6 })
    const row = memo(6)!
    assert.deepEqual(
      { ...row, created_at: "" },
      { id: 6, segment_id: 2, side: "target", mark_id: null, src_exact: "등불", src_prefix: "항구는 먼저 깨어났다.\n", src_suffix: "은 꺼져 있었다.", src_start: 13, src_end: 15, body: "가스등일 수도", resolved: 0, created_at: "", parent_id: null, author: "translator", kind: "meaning", external: 1, version: was },
    )
    assert.match(String(row.created_at), /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/)
    assert.equal(version(2), was, "the paragraph did not change")
    assert.deepEqual(run("addMemo", { segmentId: 2, side: "source", at: at(2, "source", "two"), body: "둘?", kind: "fact", external: false }), { id: 7 })
    assert.deepEqual([memo(7)!.side, memo(7)!.src_exact, memo(7)!.src_start, memo(7)!.kind, memo(7)!.external], ["source", "two", 5, "fact", 0])
    writer.undo()
    writer.undo()
    assert.deepEqual(memos(), before)
    writer.redo()
    assert.deepEqual(memo(6), row, "the same memo, made when it was")
  })

  test("a place that is not some words of one block of that side, as the page sees it, is refused; nothing is written", async () => {
    const { memos, ops, at, run, version } = await fixture()
    const before = memos()
    const v = version(2)
    const ok = { segmentId: 2, side: "target", body: "가", kind: "wording", external: true }
    for (const [place, status, message] of [
      [{ start: 0, end: 2, expectVersion: v - 1 }, 409, /changed since it was read/],
      [{ start: 2, end: 2, expectVersion: v }, 400, /words/],
      [{ start: 3, end: 4, expectVersion: v }, 400, /words/], // a blank alone
      [{ start: 10, end: 14, expectVersion: v }, 400, /one block/],
    ] as [object, number, RegExp][])
      assert.throws(() => run("addMemo", { ...ok, at: place }), refused(status, message), JSON.stringify(place))
    assert.throws(() => run("addMemo", { ...ok, segmentId: 1, at: { start: 0, end: 1, expectVersion: version(1) } }), refused(400, /no translation/))
    assert.throws(() => run("addMemo", { ...ok, side: "source", at: { start: 0, end: 99, expectVersion: v } }), refused(400, /words/), "past the source's end")
    assert.throws(() => run("addMemo", { ...ok, segmentId: 99, at: at(2, "target", "등불") }), refused(404))
    for (const bad of [{ body: "" }, { body: "  " }, { kind: "other" }, { side: "both" }, { external: 1 }]) assert.throws(() => run("addMemo", { ...ok, at: at(2, "target", "등불"), ...bad }), refused(400), JSON.stringify(bad))
    assert.deepEqual([memos(), ops()], [before, []])
  })

  test("a memo's words, kind, status and whom it is for are changed, each or together; undone, it is as it was", async () => {
    const { writer, memo, run, ops } = await fixture()
    const was = memo(5)!
    // one from before this app has no kind until it is given one
    assert.deepEqual([was.kind, was.external, was.resolved], [null, 0, 0])
    assert.deepEqual(run("setMemo", { id: 5, kind: "meaning" }), { id: 5 })
    run("setMemo", { id: 5, body: " 하나라는 뜻 ", done: true, external: true, was: "무슨 뜻일까" })
    assert.deepEqual({ ...memo(5) }, { ...was, kind: "meaning", body: "하나라는 뜻", resolved: 1, external: 1, version: 1 })
    // as it is already: nothing is logged
    run("setMemo", { id: 5, done: true })
    assert.deepEqual(ops().map((o) => o.name), ["setMemo", "setMemo"])
    assert.deepEqual(ops()[0]!.segment_ids, "[1]")
    writer.undo()
    assert.deepEqual({ ...memo(5) }, { ...was, kind: "meaning" })
    writer.undo()
    assert.deepEqual(memo(5), was)
  })

  test("a memo keeps the version its paragraph had when its words or its being done were last settled, through undo and redo", async () => {
    const { writer, memo, run, at, version } = await fixture()
    const of = (id: number) => memo(id)!.version
    // one from before has none, and a new one has its paragraph's as it is put
    assert.equal(of(5), null)
    run("addMemo", { segmentId: 2, side: "target", at: at(2, "target", "등불"), body: "가스등일 수도", kind: "meaning", external: true })
    const put = version(2)
    assert.equal(of(6), put)
    // the paragraph moves on: the memo is about what it was
    writer.execute("updateSegment", { id: 2, targetDoc: docOf("항구는 먼저 깨어났다.", "등불은 이미 꺼져 있었다.") })
    const moved = version(2)
    assert.ok(moved > put)
    // what it is about and whom it is for settle nothing of what it says
    run("setMemo", { id: 6, kind: "wording", external: false })
    assert.equal(of(6), put)
    // marked done: settled on the paragraph as it is now
    run("setMemo", { id: 6, done: true })
    assert.equal(of(6), moved)
    writer.undo()
    assert.deepEqual([memo(6)!.resolved, of(6)], [0, put])
    // done again once Claude has moved the paragraph on: it is as the log has it, not as the paragraph is by then
    writer.execute("updateSegment", { id: 2, status: "reviewed" }, { actor: "agent", toolUseId: "toolu_1" })
    assert.ok(version(2) > moved)
    writer.redo()
    assert.deepEqual([memo(6)!.resolved, of(6)], [1, moved])
    // its words changed: settled anew; taken away and brought back: as it was
    run("setMemo", { id: 6, body: "가스등이다", was: "가스등일 수도" })
    assert.equal(of(6), version(2))
    const kept = memo(6)
    run("deleteMemo", { id: 6, was: "가스등이다" })
    writer.undo()
    assert.deepEqual(memo(6), kept)
    // a memo brought back by a change logged before versions were kept has none
    writer.execute("addMemo", { id: 9, segmentId: 1, side: "source", anchor: null, body: "옛 메모", kind: null, external: false, done: false, author: "translator", createdAt: "2026-01-01 00:00:00" })
    assert.equal(of(9), null)
    // one from before, given words: about its paragraph as it is now
    run("setMemo", { id: 5, body: "하나라는 뜻", was: "무슨 뜻일까" })
    assert.equal(of(5), version(1))
    writer.undo()
    assert.equal(of(5), null)
  })

  test("a memo marked done still finds the translation it was about, once the paragraph has been written again", async () => {
    const { writer, book, memo, run, at } = await fixture()
    run("addMemo", { segmentId: 2, side: "target", at: at(2, "target", "등불"), body: "가스등이 아니라 등불로 둔다", kind: "wording", external: false })
    run("setMemo", { id: 6, done: true })
    writer.execute("updateSegment", { id: 2, targetDoc: docOf("항구가 먼저 깼다.", "가로등은 꺼져 있었다.") })
    writer.execute("updateSegment", { id: 2, status: "reviewed" })
    assert.deepEqual(book.translationAt(2, Number(memo(6)!.version)), docOf(...TWO.split("\n")))
  })

  test("a memo that is not there, that changed unseen, or given nothing or nonsense to set, is refused", async () => {
    const { memos, ops, run } = await fixture()
    const before = memos()
    assert.throws(() => run("setMemo", { id: 99, done: true }), refused(404, /memo 99 not found/))
    assert.throws(() => run("setMemo", { id: 5, body: "새 말", was: "다른 말" }), refused(409, /changed since it was read/))
    assert.throws(() => run("setMemo", { id: 5 }), refused(400, /nothing to set/))
    for (const bad of [{ body: " " }, { kind: "other" }, { done: 1 }]) assert.throws(() => run("setMemo", { id: 5, ...bad }), refused(400), JSON.stringify(bad))
    assert.deepEqual([memos(), ops()], [before, []])
  })

  test("a memo is taken away, and undo brings it back as it was; not one that changed unseen", async () => {
    const { writer, memos, memo, run } = await fixture()
    const before = memos()
    assert.throws(() => run("deleteMemo", { id: 5, was: "다른 말" }), refused(409))
    assert.equal(run("deleteMemo", { id: 5, was: "무슨 뜻일까" }), null)
    assert.equal(memo(5), null)
    // its number is not given to another meanwhile
    assert.deepEqual(run("addMemo", { segmentId: 1, side: "source", at: { start: 0, end: 5, expectVersion: 1 }, body: "가", kind: "wording", external: true }), { id: 6 })
    writer.undo()
    writer.undo()
    assert.deepEqual(memos(), before)
  })

  test("a chapter's memos are read in the order of the book, each with where it is and what it is", async () => {
    const { book, run, at } = await fixture()
    run("addMemo", { segmentId: 2, side: "target", at: at(2, "target", "등불"), body: "가스등일 수도", kind: "meaning", external: true })
    run("setMemo", { id: 6, done: true })
    const listed = book.listMemos(1)
    assert.deepEqual(listed.map((m) => ({ ...m, createdAt: "" })), [
      { id: 5, segmentId: 1, side: "source", anchor: { exact: "one", prefix: "alpha ", suffix: "", start: 6, end: 9 }, body: "무슨 뜻일까", kind: null, external: false, done: false, author: "translator", createdAt: "" },
      { id: 6, segmentId: 2, side: "target", anchor: { exact: "등불", prefix: "항구는 먼저 깨어났다.\n", suffix: "은 꺼져 있었다.", start: 13, end: 15 }, body: "가스등일 수도", kind: "meaning", external: true, done: true, author: "translator", createdAt: "" },
    ])
    assert.throws(() => book.listMemos(99), refused(404))
  })
})
