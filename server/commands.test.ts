// Writing to a book: every change is a logged command, taken back and done again by whoever made it.
// The rules are the prototype's (its commands.test.mjs), with this app's floor under undo (docs/data-contract.md §5).
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import type { Doc, Segment } from "../shared/protocol.ts"
import { RequestError, openBook } from "./book.ts"
import { openWriter, type By, type Writer } from "./commands.ts"
import { LATEST } from "./migrate.ts"
import { bookCopy, newBook, ofTheRealBook } from "./testing.ts"

const ROOT = resolve(import.meta.dirname, "..")
const SCHEMA = readFileSync(join(ROOT, "db/schema.sql"), "utf8")
const CLAUDE: By = { actor: "agent", toolUseId: "toolu_test" }

const doc = (...paragraphs: string[]): Doc => ({ type: "doc", content: paragraphs.map((text) => ({ type: "paragraph", content: text ? [{ type: "text", text }] : [] })) })
const refused = (status: number, message?: string | RegExp) => (e: unknown) =>
  e instanceof RequestError && e.status === status && (message === undefined || (typeof message === "string" ? e.message === message : message.test(e.message)))

describe("writing to a book", () => {
  let dir: string
  let n = 0
  const open: { writer: Writer; sql: DatabaseSync }[] = []
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-commands-")) })
  after(() => {
    for (const o of open) { o.writer.close(); o.sql.close() }
    rmSync(dir, { recursive: true, force: true })
  })

  /** A small book at this app's version: four paragraphs, the second with a translation. `sql` is a second connection for looking. */
  const fixture = async () => {
    const path = await newBook(join(dir, `book-${n++}.db`), (db) => {
      db.exec("INSERT INTO chapter(id, book_id, idx, title) VALUES (1, 1, 0, 'One')")
      const insert = db.prepare("INSERT INTO segment(id, chapter_id, idx, page_start, page_end, source_doc, source_text, target_doc, target_text, status) VALUES (?, 1, ?, 1, 1, ?, ?, ?, ?, ?)")
      const texts = ["alpha", "alpha beta gamma delta", "epsilon zeta", "eta theta"]
      texts.forEach((text, i) => insert.run(i + 1, i, JSON.stringify(doc(text)), text, i === 1 ? JSON.stringify(doc("알파 베타")) : null, i === 1 ? "알파 베타" : null, i === 1 ? "draft" : "untranslated"))
    })
    const writer = openWriter(path)
    const sql = new DatabaseSync(path, { readOnly: true })
    open.push({ writer, sql })
    const row = (id: number) => ({ ...sql.prepare("SELECT * FROM segment WHERE id = ?").get(id) })
    const count = (query: string) => Number(Object.values(sql.prepare(query).get() ?? {})[0])
    const update = (params: Record<string, unknown>, by?: By) => writer.execute("updateSegment", params, by) as Segment
    /** Everything but what every write moves: the version and the time. */
    const content = (id: number) => { const { version: _v, updated_at: _u, ...rest } = row(id); return rest }
    return { path, writer, sql, row, count, update, content }
  }

  test("a first translation moves the status to draft, clearing it moves back, and earlier translations are kept", async () => {
    const { update, count, writer } = await fixture()
    const r1 = update({ id: 3, targetDoc: doc("엡실론 제타") })
    assert.equal(r1.status, "draft")
    assert.equal(r1.targetText, "엡실론 제타")
    assert.deepEqual(r1.targetDoc, doc("엡실론 제타"))
    assert.equal(count("SELECT count(*) FROM segment_version WHERE segment_id = 3 AND target_doc IS NOT NULL"), 0, "no translation to keep yet")
    update({ id: 3, targetDoc: doc("엡실론 제타 다시") })
    assert.equal(count("SELECT count(*) FROM segment_version WHERE segment_id = 3 AND target_doc IS NOT NULL"), 1)
    assert.equal(update({ id: 3, status: "final" }).status, "final")
    const cleared = update({ id: 3, targetDoc: null })
    assert.equal(cleared.status, "untranslated")
    assert.equal(cleared.targetText, null)
    assert.equal(cleared.targetDoc, null)
    assert.equal(count("SELECT count(*) FROM segment WHERE id = 3 AND target_doc IS NULL"), 1, "no translation is stored as none, not as the text 'null'")
    assert.equal(update({ id: 3, targetDoc: doc("  ") }).status, "untranslated", "blank is not a translation")
    assert.throws(() => update({ id: 3, status: "done" }), refused(400))
    writer.undo()
    assert.equal(count("SELECT status = 'untranslated' FROM segment WHERE id = 3"), 1)
  })

  test("a version finds the translation its paragraph had then: none yet, the first, one left as it was while the status moved, one put back", async () => {
    const { path, update, row, writer, sql } = await fixture()
    const book = openBook(path)
    try {
      const version = () => Number(row(3).version)
      const at: [number, Doc | null][] = [[version(), null]]
      const did = (params: Record<string, unknown>, now: Doc | null) => { update({ id: 3, ...params }); at.push([version(), now]) }
      // the versions are the book's: another paragraph's changes come between this one's
      did({ targetDoc: doc("문어") }, doc("문어"))
      update({ id: 4, targetDoc: doc("에타 세타") })
      did({ status: "reviewed" }, doc("문어"))
      did({ targetDoc: doc("엘 풀포") }, doc("엘 풀포"))
      did({ text: "epsilon, zeta" }, doc("엘 풀포"))
      writer.undo()
      at.push([version(), doc("엘 풀포")])
      writer.undo()
      at.push([version(), doc("문어")])
      did({ targetDoc: null }, null)
      did({ targetDoc: doc("엘 풀포") }, doc("엘 풀포"))
      assert.equal(new Set(at.map(([v]) => v)).size, at.length, "each its own version")
      for (const [v, translation] of at) assert.deepEqual(book.translationAt(3, v), translation, `at version ${v}`)
      // what was replaced is kept with the version the paragraph had with it, a first translation's "none" too
      assert.deepEqual(sql.prepare("SELECT target_doc, version FROM segment_version WHERE segment_id = 3 ORDER BY id").all().map((r) => [r.target_doc === null ? null : JSON.parse(String(r.target_doc)), r.version]),
        [[null, at[0]![0]], [doc("문어"), at[2]![0]], [doc("엘 풀포"), at[5]![0]], [doc("문어"), at[6]![0]], [null, at[7]![0]]])
      // ¶2 was translated before versions were kept with what is replaced: only what it has now is known
      assert.deepEqual(book.translationAt(2, Number(row(2).version)), doc("알파 베타"))
      assert.throws(() => book.translationAt(3, version() + 1), refused(400, /has not been at version/))
      assert.throws(() => book.translationAt(99, 1), refused(404))
    } finally {
      book.close()
    }
  })

  test("the translation's plain text is its paragraphs joined by a newline; the source is one paragraph", async () => {
    const { update, row } = await fixture()
    assert.equal(update({ id: 1, targetDoc: doc("하나", "둘", "셋") }).targetText, "하나\n둘\n셋")
    assert.equal(row(1).target_text, "하나\n둘\n셋")
    const italic: Doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Moby-" }, { type: "text", text: "Dick", marks: [{ type: "italic" }] }] }] }
    const marked = update({ id: 1, doc: italic, text: "ignored when a doc is sent" })
    assert.equal(marked.sourceText, "Moby-Dick")
    assert.deepEqual(marked.sourceDoc, italic)
    assert.equal(update({ id: 1, text: "plain again" }).sourceText, "plain again")
    assert.deepEqual(JSON.parse(String(row(1).source_doc)), doc("plain again"))
    assert.throws(() => update({ id: 1, doc: doc("one", "two") }), refused(400, /single paragraph/))
    assert.throws(() => update({ id: 1, doc: { type: "doc", content: [{ type: "heading", content: [] }] } }), refused(400))
    assert.throws(() => update({ id: 1, targetDoc: { type: "doc", content: [] } }), refused(400))
    assert.throws(() => update({ id: 1, kind: "poem" }), refused(400))
  })

  test("the source cannot be saved empty: a paragraph is removed by merging, not by emptying it", async () => {
    const { update, content, count } = await fixture()
    const before = content(3)
    assert.throws(() => update({ id: 3, text: "" }), refused(400, /source cannot be empty/))
    assert.throws(() => update({ id: 3, text: "   " }), refused(400, /source cannot be empty/))
    assert.throws(() => update({ id: 3, doc: doc("") }), refused(400, /source cannot be empty/))
    assert.deepEqual(content(3), before)
    assert.equal(count("SELECT count(*) FROM ops"), 0)
    assert.equal(update({ id: 3, text: " epsilon " }).sourceText, " epsilon ", "blanks around words are kept as typed")
  })

  test("do, undo, redo: the paragraph goes forward, back to what it was, and forward again", async () => {
    const { update, content, writer } = await fixture()
    const was = content(2)
    update({ id: 2, text: "changed", targetDoc: doc("바뀜"), kind: "blockquote", verified: true, status: "reviewed" })
    const is = content(2)
    assert.notDeepEqual(is, was)
    assert.deepEqual({ source_text: is.source_text, target_text: is.target_text, kind: is.kind, verified: is.verified, status: is.status }, { source_text: "changed", target_text: "바뀜", kind: "blockquote", verified: 1, status: "reviewed" })
    assert.deepEqual(writer.undo(), { id: 1, name: "updateSegment", segmentIds: [2], actor: "translator" })
    assert.deepEqual(content(2), was)
    assert.deepEqual(writer.redo(), { id: 1, name: "updateSegment", segmentIds: [2], actor: "translator" })
    assert.deepEqual(content(2), is)
  })

  test("every change gives the paragraph a new, higher version — undo and redo too", async () => {
    const { update, row, writer } = await fixture()
    const v0 = Number(row(3).version)
    const v1 = update({ id: 3, targetDoc: doc("엡실론") }).version
    assert.ok(v1 > v0)
    assert.equal(row(3).version, v1)
    writer.undo()
    const v2 = Number(row(3).version)
    assert.ok(v2 > v1, "undo is a change too: a new number, not the old one back")
    writer.redo()
    assert.ok(Number(row(3).version) > v2)
    assert.equal(Number(row(4).version), 4, "another paragraph's version does not move")
  })

  test("a write that expects an older version is refused and writes nothing; one that expects the current goes through", async () => {
    const { update, row, count, content } = await fixture()
    const seen = Number(row(3).version)
    update({ id: 3, status: "draft" }, CLAUDE) // someone else, meanwhile
    const before = content(3)
    assert.throws(() => update({ id: 3, text: "overwritten", expectVersion: seen }), refused(409, "paragraph 3 changed since it was read"))
    assert.deepEqual(content(3), before)
    assert.equal(count("SELECT count(*) FROM ops"), 1)
    assert.equal(update({ id: 3, text: "epsilon zeta!", expectVersion: Number(row(3).version) }).sourceText, "epsilon zeta!")
  })

  test("redo of a write made with an expected version does not depend on that version", async () => {
    const { update, row, writer, sql } = await fixture()
    update({ id: 3, text: "first", expectVersion: Number(row(3).version) })
    assert.ok(!String(sql.prepare("SELECT params FROM ops").get()?.params).includes("expectVersion"), "it is not part of the logged command")
    writer.undo()
    assert.ok(writer.redo())
    assert.equal(row(3).source_text, "first")
  })

  test("a save that changes nothing is not a change: no log row, no new version", async () => {
    const { update, row, count, writer } = await fixture()
    const v = Number(row(2).version)
    const same = update({ id: 2, text: "alpha beta gamma delta", targetDoc: doc("알파 베타"), status: "draft", kind: "paragraph", verified: false })
    assert.equal(same.version, v)
    assert.equal(update({ id: 2 }).version, v)
    assert.equal(count("SELECT count(*) FROM ops"), 0)
    assert.equal(count("SELECT count(*) FROM segment_version"), 0)
    assert.equal(writer.revision(), 0)
    assert.equal(writer.undo(), null)
  })

  test("a command that fails leaves no log row and no change", async () => {
    const { update, content, count, writer } = await fixture()
    const before = content(2)
    assert.throws(() => update({ id: 2, text: "new", status: "done" }), refused(400))
    assert.throws(() => update({ id: 99, text: "nobody" }), refused(404, "paragraph 99 not found"))
    assert.throws(() => writer.execute("dropEverything", {}), refused(404))
    assert.throws(() => writer.execute("toString", {}), refused(404))
    assert.throws(() => update({ id: "2", text: "x" }), refused(400))
    assert.throws(() => update({ id: 2, nonsense: true }), refused(400))
    assert.deepEqual(content(2), before)
    assert.equal(count("SELECT count(*) FROM ops"), 0)
    assert.equal(count("SELECT count(*) FROM segment_version"), 0)
    assert.equal(writer.revision(), 0)
  })

  test("the log row holds the command and its inverse as the prototype wrote them", async () => {
    const { update, sql } = await fixture()
    update({ id: 3, targetDoc: doc("엡실론") })
    const op = sql.prepare("SELECT * FROM ops").get()!
    assert.deepEqual({ name: op.name, inverse_name: op.inverse_name, segment_ids: op.segment_ids, actor: op.actor, tool_use_id: op.tool_use_id, undone: op.undone },
      { name: "updateSegment", inverse_name: "updateSegment", segment_ids: "[3]", actor: "translator", tool_use_id: null, undone: 0 })
    assert.equal(op.id, 1)
    assert.deepEqual(JSON.parse(String(op.params)), { id: 3, doc: doc("epsilon zeta"), text: "epsilon zeta", kind: "paragraph", verified: false, targetDoc: doc("엡실론"), status: "draft" })
    assert.deepEqual(JSON.parse(String(op.inverse_params)), { id: 3, doc: doc("epsilon zeta"), text: "epsilon zeta", kind: "paragraph", verified: false, targetDoc: null, status: "untranslated" })
    assert.match(String(sql.prepare("SELECT value FROM meta WHERE key = 'last_edit_at'").get()?.value), /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/)
  })

  test("a change is the translator's unless it says otherwise; Claude's carries its tool call, its conversation and the model, through undo and redo", async () => {
    const { update, sql, writer } = await fixture()
    update({ id: 3, status: "draft" })
    update({ id: 4, status: "draft" }, { actor: "agent", toolUseId: "toolu_X", conversationId: "conv-1", model: "claude-opus-5-5" })
    const whose = () => sql.prepare("SELECT actor, tool_use_id, conversation_id, model FROM ops ORDER BY id").all().map((r) => [r.actor, r.tool_use_id, r.conversation_id, r.model])
    assert.deepEqual(whose(), [["translator", null, null, null], ["agent", "toolu_X", "conv-1", "claude-opus-5-5"]])
    assert.ok(writer.undo(CLAUDE) && writer.redo(CLAUDE))
    assert.deepEqual(whose(), [["translator", null, null, null], ["agent", "toolu_X", "conv-1", "claude-opus-5-5"]])
    assert.throws(() => update({ id: 3, status: "reviewed" }, { actor: "someone" } as unknown as By))
    assert.equal(sql.prepare("SELECT status FROM segment WHERE id = 3").get()?.status, "draft", "the refused change wrote nothing")
  })

  test("undo and redo are each writer's own, and return null when there is nothing", async () => {
    const { update, writer, row } = await fixture()
    assert.equal(writer.undo(), null)
    assert.equal(writer.redo(), null)
    update({ id: 4, status: "draft" }, CLAUDE)
    assert.equal(writer.undo(), null, "the translator's undo does not take back Claude's change")
    assert.equal(row(4).status, "draft")
    assert.equal(writer.undo(CLAUDE)?.actor, "agent")
    assert.equal(row(4).status, "untranslated")
    assert.equal(writer.redo(), null)
    assert.equal(writer.redo(CLAUDE)?.actor, "agent")
    assert.equal(row(4).status, "draft")
  })

  test("the editor's change is the editor's: on an undo of its own, kept as theirs, and named when it stands in the way", async () => {
    const { update, writer, row, sql } = await fixture()
    const EDITOR = { actor: "editor" } as const
    update({ id: 3, targetDoc: doc("번역자의 것") })
    update({ id: 3, targetDoc: doc("편집자의 것") }, EDITOR)
    assert.equal(sql.prepare("SELECT actor FROM ops ORDER BY id DESC LIMIT 1").get()?.actor, "editor")
    assert.equal(writer.undo(CLAUDE), null, "not the conversation's")
    assert.throws(() => writer.undo(), refused(409, "The editor changed ¶3 after this"))
    assert.equal(writer.undo(EDITOR)?.actor, "editor")
    assert.equal(row(3).target_text, "번역자의 것")
    assert.equal(writer.undo()?.actor, "translator")
    // only a change of the editor's ends the editor's redo
    assert.equal(writer.redo(EDITOR)?.actor, "editor")
    assert.equal(row(3).target_text, "편집자의 것")
  })

  test("a new change ends its own writer's redo, and only that", async () => {
    const { update, writer, count, row } = await fixture()
    update({ id: 3, text: "Claude's ¶3" }, CLAUDE)
    writer.undo(CLAUDE)
    update({ id: 1, verified: true })
    writer.undo()
    assert.equal(count("SELECT count(*) FROM ops WHERE undone = 1"), 2)
    update({ id: 4, verified: true })
    assert.equal(count("SELECT count(*) FROM ops WHERE undone = 1"), 1)
    assert.equal(writer.redo(), null, "the translator's new change ended the translator's redo")
    assert.deepEqual(writer.redo(CLAUDE)?.segmentIds, [3], "but not Claude's")
    assert.equal(row(3).source_text, "Claude's ¶3")
  })

  test("undo is refused when a later change, still standing, touched the same paragraph; nothing is written", async () => {
    const { update, writer, content, count, row } = await fixture()
    update({ id: 2, text: "mine" })
    update({ id: 2, text: "Claude's over mine" }, CLAUDE)
    const before = content(2)
    assert.throws(() => writer.undo(), refused(409, "Claude changed ¶2 after this"))
    assert.deepEqual(content(2), before)
    assert.equal(count("SELECT count(*) FROM ops WHERE undone = 1"), 0)
    // once Claude's change is taken back, the translator's goes too
    assert.equal(writer.undo(CLAUDE)?.actor, "agent")
    assert.equal(writer.undo()?.actor, "translator")
    assert.equal(row(2).source_text, "alpha beta gamma delta")
    // and the other way round
    update({ id: 3, text: "Claude's" }, CLAUDE)
    update({ id: 3, text: "mine over Claude's" })
    assert.throws(() => writer.undo(CLAUDE), refused(409, "You changed ¶3 after this"))
    update({ id: 4, text: "elsewhere" }, CLAUDE)
    assert.equal(writer.undo(CLAUDE)?.segmentIds[0], 4, "a later change to another paragraph does not stand in the way")
  })

  test("redo is refused over a later change to the same paragraph", async () => {
    const { update, writer } = await fixture()
    update({ id: 2, text: "mine" })
    writer.undo()
    update({ id: 2, text: "Claude's" }, CLAUDE)
    assert.throws(() => writer.redo(), refused(409, "Claude changed ¶2 after this"))
  })

  test("the revision counts changes that were made: do, undo and redo, not refusals", async () => {
    const { update, writer } = await fixture()
    assert.equal(writer.revision(), 0)
    update({ id: 3, status: "draft" })
    assert.equal(writer.revision(), 1)
    writer.undo()
    assert.equal(writer.revision(), 2)
    writer.redo()
    assert.equal(writer.revision(), 3)
    assert.throws(() => update({ id: 3, status: "done" }))
    assert.equal(writer.undo(CLAUDE), null)
    assert.equal(writer.revision(), 3)
  })

  test("what is being typed is kept as a draft: the latest per paragraph, outside the book's history", async () => {
    const { writer, sql, row, count, update } = await fixture()
    const before = { ...row(3) }
    writer.saveDraft(3, "target", doc("엡실"), 3)
    writer.saveDraft(3, "target", doc("엡실론", "둘째 문단"), 3)
    writer.saveDraft(3, "source", doc("epsilon zeta, fixed"), 3)
    assert.deepEqual(sql.prepare("SELECT segment_id, side, doc, base_version FROM draft ORDER BY side").all().map((r) => ({ ...r })), [
      { segment_id: 3, side: "source", doc: JSON.stringify(doc("epsilon zeta, fixed")), base_version: 3 },
      { segment_id: 3, side: "target", doc: JSON.stringify(doc("엡실론", "둘째 문단")), base_version: 3 },
    ])
    assert.deepEqual({ ...row(3) }, before, "the paragraph itself is not touched")
    assert.equal(count("SELECT count(*) FROM ops"), 0)
    assert.equal(count("SELECT count(*) FROM meta WHERE key = 'last_edit_at'"), 0, "a draft is not an edit of the book")
    assert.equal(writer.revision(), 0)
    assert.equal(writer.undo(), null)
    assert.throws(() => writer.saveDraft(99, "target", doc("x"), 0), refused(404))
    // a change to the paragraph — Claude's, say — leaves the draft; its base version tells it is older
    const changed = update({ id: 3, text: "epsilon zeta, revised" }, CLAUDE)
    assert.deepEqual(changed.drafts.target && { doc: changed.drafts.target.doc, baseVersion: changed.drafts.target.baseVersion }, { doc: doc("엡실론", "둘째 문단"), baseVersion: 3 })
    assert.deepEqual(changed.drafts.source?.doc, doc("epsilon zeta, fixed"))
    assert.ok(changed.version > 3)
    writer.dropDraft(3, "target")
    writer.dropDraft(3, "target")
    assert.equal(count("SELECT count(*) FROM draft"), 1, "the source's draft stays")
    writer.dropDraft(3, "source")
    assert.equal(count("SELECT count(*) FROM draft"), 0)
    assert.deepEqual(update({ id: 3, status: "draft" }).drafts, { source: null, target: null })
  })

  test("the translator's principles are kept in the book's meta, outside its history; none kept, none there", async () => {
    const { writer, sql, count } = await fixture()
    const kept = () => sql.prepare("SELECT value FROM meta WHERE key = 'translator_principles'").get()?.value ?? null
    assert.equal(kept(), null)
    writer.setPrinciples("1. 존댓말로 옮긴다.")
    writer.setPrinciples("1. 존댓말로 옮긴다.\n2. 숫자는 아라비아 숫자로.")
    assert.equal(kept(), "1. 존댓말로 옮긴다.\n2. 숫자는 아라비아 숫자로.")
    // none at all is something kept too: the translator wants no principles
    writer.setPrinciples("")
    assert.equal(kept(), "")
    assert.equal(count("SELECT count(*) FROM ops"), 0)
    assert.equal(count("SELECT count(*) FROM meta WHERE key = 'last_edit_at'"), 0, "not an edit of the book's text")
    assert.equal(writer.revision(), 0)
    assert.equal(writer.undo(), null)
    writer.setPrinciples(null)
    assert.equal(kept(), null)
  })

  test("every change that was made is announced once it is committed: who, what, which paragraphs", async () => {
    const { update, writer, sql } = await fixture()
    const heard: unknown[] = []
    const stop = writer.watch((change) => {
      // by the time it is announced, another connection sees it
      heard.push({ ...change, committed: Number(sql.prepare("SELECT count(*) n FROM ops WHERE undone = 0").get()?.n) })
    })
    update({ id: 3, status: "draft" })
    update({ id: 4, status: "draft" }, CLAUDE)
    writer.undo()
    writer.redo()
    assert.deepEqual(heard, [
      { opId: 1, name: "updateSegment", segmentIds: [3], kind: "do", actor: "translator", committed: 1 },
      { opId: 2, name: "updateSegment", segmentIds: [4], kind: "do", actor: "agent", committed: 2 },
      { opId: 1, name: "updateSegment", segmentIds: [3], kind: "undo", actor: "translator", committed: 1 },
      { opId: 1, name: "updateSegment", segmentIds: [3], kind: "redo", actor: "translator", committed: 2 },
    ])
    // what changed nothing, or was refused, is not announced; nor is a draft
    update({ id: 3, status: "draft" })
    assert.throws(() => update({ id: 3, status: "done" }))
    assert.equal(writer.undo(CLAUDE)?.id, 2)
    writer.saveDraft(3, "target", doc("치던 글"), 3)
    assert.equal(heard.length, 5)
    stop()
    update({ id: 1, verified: true })
    assert.equal(heard.length, 5, "one that stopped watching hears nothing more")
  })

  test("a watcher that throws does not undo the change, nor silence the others", async () => {
    const { update, writer, row } = await fixture()
    const heard: number[] = []
    writer.watch(() => { throw new Error("a watcher broke") })
    writer.watch((change) => heard.push(change.opId))
    assert.equal(update({ id: 3, status: "draft" }).status, "draft")
    assert.equal(row(3).status, "draft")
    assert.deepEqual(heard, [1])
  })

  test("Claude's changes are taken back by their tool calls, newest first, as one step: the paragraphs are as they were", async () => {
    const { update, writer, content, count } = await fixture()
    const before = [content(2), content(3), content(4)]
    update({ id: 3, targetDoc: doc("하나") }, { actor: "agent", toolUseId: "toolu_a" })
    update({ id: 3, targetDoc: doc("둘") }, { actor: "agent", toolUseId: "toolu_b" })
    update({ id: 4, targetDoc: doc("셋") }, { actor: "agent", toolUseId: "toolu_c" })
    update({ id: 2, targetDoc: doc("넷") }, { actor: "agent", toolUseId: "toolu_other" })
    assert.deepEqual(writer.agentChanges(["toolu_a", "toolu_b", "toolu_c", "toolu_none"]).map((c) => [c.toolUseId, c.undone]), [["toolu_a", false], ["toolu_b", false], ["toolu_c", false]])
    const heard: string[] = []
    const stop = writer.watch((c) => heard.push(`${c.kind} ${c.name} ${c.segmentIds} ${c.actor}`))
    const revision = writer.revision()
    const undone = writer.undoAgent(["toolu_a", "toolu_b", "toolu_c"])
    stop()
    assert.deepEqual(undone.map((c) => c.segmentIds), [[4], [3], [3]], "newest first")
    assert.deepEqual([content(3), content(4)], [before[1], before[2]])
    assert.notDeepEqual(content(2), before[0], "a change of another tool call stands")
    assert.deepEqual(heard, ["undo updateSegment 4 agent", "undo updateSegment 3 agent", "undo updateSegment 3 agent"])
    assert.equal(writer.revision(), revision + 3)
    assert.deepEqual(writer.agentChanges(["toolu_a", "toolu_b", "toolu_c"]).map((c) => c.undone), [true, true, true])
    assert.equal(count("SELECT count(*) FROM ops WHERE undone = 1"), 3)
    // taken back already: nothing more to take back, and nothing said
    assert.deepEqual(writer.undoAgent(["toolu_a", "toolu_b", "toolu_c"]), [])
    assert.deepEqual(writer.undoAgent([]), [])
    assert.equal(writer.revision(), revision + 3)
  })

  test("Claude's changes are not taken back over a later change to the same paragraph: none of them is", async () => {
    const { update, writer, content, count } = await fixture()
    update({ id: 3, targetDoc: doc("하나") }, { actor: "agent", toolUseId: "toolu_a" })
    update({ id: 4, targetDoc: doc("둘") }, { actor: "agent", toolUseId: "toolu_b" })
    update({ id: 4, targetDoc: doc("둘, 고침") })
    const standing = [content(3), content(4)]
    const revision = writer.revision()
    assert.throws(() => writer.undoAgent(["toolu_a", "toolu_b"]), refused(409, "You changed ¶4 after this"))
    assert.deepEqual([content(3), content(4)], standing, "not even the paragraph nobody touched since")
    assert.equal(count("SELECT count(*) FROM ops WHERE undone = 1"), 0)
    assert.equal(writer.revision(), revision)
    // a later change by Claude that is not among them stands in the way too
    update({ id: 3, targetDoc: doc("하나, 다시") }, { actor: "agent", toolUseId: "toolu_c" })
    assert.throws(() => writer.undoAgent(["toolu_a"]), refused(409, "Claude changed ¶3 after this"))
    // with it among them, both go
    assert.equal(writer.undoAgent(["toolu_a", "toolu_c"]).length, 2)
  })

  test("the translator's answer on Claude's card is the conversation's: taken back with it, not by the translator's undo; never one from before this app", async () => {
    const { update, writer, sql, path, row } = await fixture()
    update({ id: 3, targetDoc: doc("카드로 받은 것") }, { actor: "translator", toolUseId: "toolu_card" })
    update({ id: 1, verified: true })
    assert.deepEqual(writer.undo()?.segmentIds, [1], "the translator's own")
    assert.equal(writer.undo(), null, "not what they let Claude write")
    assert.equal(row(3).target_text, "카드로 받은 것")
    assert.deepEqual(writer.agentChanges(["toolu_card"]).map((c) => [c.toolUseId, c.undone]), [["toolu_card", false]])
    assert.deepEqual(writer.undoAgent(["toolu_card"]).map((c) => c.actor), ["translator"])
    assert.equal(row(3).target_text, null)
    // the translator's new change ends their own redo, not the conversation's
    update({ id: 1, verified: true })
    assert.equal(writer.redo(), null)
    assert.deepEqual(writer.agentChanges(["toolu_card"]).map((c) => c.undone), [true])
    update({ id: 4, targetDoc: doc("옛것") }, { actor: "agent", toolUseId: "toolu_old" })
    const opId = Number(sql.prepare("SELECT max(id) id FROM ops").get()!.id)
    // the same book opened with that change under the floor: it is history
    const raise = new DatabaseSync(path)
    raise.prepare("UPDATE meta SET value = ? WHERE key = 'undo_floor'").run(String(opId))
    raise.close()
    const later = openWriter(path)
    try {
      assert.deepEqual(later.undoAgent(["toolu_old"]), [])
      assert.deepEqual(later.agentChanges(["toolu_old"]), [])
    } finally {
      later.close()
    }
  })

  test("a book that is not at this app's version is not written to", async () => {
    for (const version of [0, LATEST + 1]) {
      const path = join(dir, `other-v${version}.db`)
      const db = new DatabaseSync(path)
      db.exec(SCHEMA)
      db.exec(`PRAGMA user_version = ${version}`)
      db.close()
      assert.throws(() => openWriter(path), new RegExp(`book version ${version}`))
    }
    assert.throws(() => openWriter(join(dir, "missing.db")), /no book database/)
  })
})

describe("the floor under undo: changes made before this app are history only", () => {
  let dir: string
  let writer: Writer
  let sql: DatabaseSync
  let floor: number
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "fitz-floor-"))
    const { path } = await bookCopy(dir, "migrated")
    writer = openWriter(path)
    sql = new DatabaseSync(path, { readOnly: true })
    floor = Number(sql.prepare("SELECT value FROM meta WHERE key = 'undo_floor'").get()?.value)
  })
  after(() => {
    writer?.close()
    sql?.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const old = () => sql.prepare("SELECT count(*) n, sum(undone) undone, max(id) top FROM ops WHERE id <= ?").get(floor)

  test("the real book has a history, and none of it can be undone or redone", ofTheRealBook, () => {
    assert.ok(floor > 0, "the copy has changes from the prototype")
    assert.deepEqual({ ...old() }, { n: floor, undone: 0, top: floor })
    const before = sql.prepare("SELECT id, version, source_text, target_text, status FROM segment ORDER BY id").all()
    assert.equal(writer.undo(), null)
    assert.equal(writer.undo(CLAUDE), null)
    assert.equal(writer.redo(), null)
    assert.equal(writer.redo(CLAUDE), null)
    assert.deepEqual(sql.prepare("SELECT id, version, source_text, target_text, status FROM segment ORDER BY id").all(), before)
    assert.equal(writer.revision(), 0)
  })

  test("a change made now is undone; the one before it, from the prototype, is not", ofTheRealBook, () => {
    const target = sql.prepare("SELECT id, target_text FROM segment WHERE target_doc IS NOT NULL ORDER BY id LIMIT 1").get()!
    const id = Number(target.id)
    writer.execute("updateSegment", { id, targetDoc: doc("새 앱에서 고친 번역") })
    assert.equal(Number(sql.prepare("SELECT max(id) m FROM ops").get()?.m), floor + 1)
    assert.deepEqual(writer.undo(), { id: floor + 1, name: "updateSegment", segmentIds: [id], actor: "translator" })
    assert.equal(sql.prepare("SELECT target_text FROM segment WHERE id = ?").get(id)?.target_text, target.target_text)
    assert.equal(writer.undo(), null, "nothing below the floor is taken back")
    assert.deepEqual({ ...old() }, { n: floor, undone: 0, top: floor })

    // a new change after an undo ends the redo — and removes only this app's undone row, never the prototype's
    writer.execute("updateSegment", { id, targetDoc: doc("다시 고친 번역") })
    assert.deepEqual({ ...old() }, { n: floor, undone: 0, top: floor })
    assert.equal(Number(sql.prepare("SELECT count(*) n FROM ops WHERE id > ?").get(floor)?.n), 1)
    assert.ok(writer.undo())
    assert.equal(sql.prepare("SELECT target_text FROM segment WHERE id = ?").get(id)?.target_text, target.target_text)
  })
})
