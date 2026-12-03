// The glossary's commands: a term's agreed form set, changed and taken away, each a change that can be taken back.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import type { BookChange } from "../shared/live-protocol.ts"
import { RequestError } from "./book.ts"
import { openWriter, type By } from "./commands.ts"
import { newBook } from "./testing.ts"

const CLAUDE: By = { actor: "agent", toolUseId: "toolu_test" }
const refused = (status: number, message?: RegExp) => (e: unknown) => e instanceof RequestError && e.status === status && (!message || message.test(e.message))

describe("the glossary's commands", () => {
  let dir: string
  let n = 0
  const open: { close: () => void }[] = []
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-glossary-")) })
  after(() => {
    for (const o of open) o.close()
    rmSync(dir, { recursive: true, force: true })
  })
  /** A book with two terms: Mara, with a memo, and the ledger, which a relation uses. */
  const fixture = async () => {
    const path = await newBook(join(dir, `book-${n++}.db`), (db) => {
      db.exec("INSERT INTO chapter(id, book_id, idx, title) VALUES (1, 1, 0, 'One')")
      db.exec(`INSERT INTO segment(id, chapter_id, idx, page_start, page_end, source_doc, source_text) VALUES (1, 1, 0, 1, 1, '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"alpha"}]}]}', 'alpha')`)
      db.exec("INSERT INTO glossary(book_id, term, translation, aliases, kind, memo) VALUES (1, 'Mara', '마라', NULL, 'person', 'her name')")
      db.exec("INSERT INTO glossary(book_id, term, translation, aliases, kind) VALUES (1, 'ledger', '장부', '원장, 치부책', 'other')")
      db.exec("INSERT INTO relation(book_id, from_term, to_term, label, segment_id) VALUES (1, 'ledger', 'ledger', '적다', 1)")
    })
    const writer = openWriter(path)
    const sql = new DatabaseSync(path, { readOnly: true })
    open.push(writer, sql)
    const row = (term: string) => {
      const r = sql.prepare("SELECT term, translation, aliases, kind, memo FROM glossary WHERE term = ?").get(term)
      return r ? { ...r } : null
    }
    const all = () => sql.prepare("SELECT term, translation, aliases, kind, memo FROM glossary ORDER BY term").all().map((r) => ({ ...r }))
    const ops = () => sql.prepare("SELECT name, params, inverse_name, inverse_params, segment_ids, actor, tool_use_id FROM ops ORDER BY id").all().map((r) => ({ ...r, params: JSON.parse(String(r.params)), inverse_params: JSON.parse(String(r.inverse_params)) }))
    const set = (params: Record<string, unknown>, by?: By) => writer.execute("setGlossaryTerm", { bookId: 1, ...params }, by)
    const remove = (params: Record<string, unknown>, by?: By) => writer.execute("removeGlossaryWord", { bookId: 1, ...params }, by)
    return { writer, row, all, ops, set, remove }
  }

  test("a term is added, undone and done again", async () => {
    const { writer, row, all, set } = await fixture()
    const before = all()
    assert.deepEqual(set({ term: "inspector", translation: "감찰관", aliases: "감찰", kind: "person" }), { term: "inspector", translation: "감찰관", aliases: "감찰", kind: "person" })
    const added = { term: "inspector", translation: "감찰관", aliases: "감찰", kind: "person", memo: null }
    assert.deepEqual(row("inspector"), added)
    writer.undo()
    assert.deepEqual(all(), before)
    writer.redo()
    assert.deepEqual(row("inspector"), added)
  })

  test("a term may be added with no form agreed yet: what is not said is empty, and its kind is other", async () => {
    const { row, set } = await fixture()
    set({ term: "crate" })
    assert.deepEqual(row("crate"), { term: "crate", translation: "", aliases: "", kind: "other", memo: null })
  })

  test("a term is changed, and undo puts it back as it was — its memo and all", async () => {
    const { writer, row, set } = await fixture()
    const was = row("Mara")
    set({ term: "Mara", translation: "메러", aliases: "마라", kind: "person" })
    assert.deepEqual(row("Mara"), { term: "Mara", translation: "메러", aliases: "마라", kind: "person", memo: "her name" })
    writer.undo()
    assert.deepEqual(row("Mara"), was)
    writer.redo()
    assert.equal(row("Mara")?.translation, "메러")
  })

  test("what is sent is tidied: the space around it, blank aliases and an alias said twice", async () => {
    const { row, set, ops } = await fixture()
    set({ term: "  Tom Hale ", translation: " 톰 헤일 ", aliases: " 헤일,, 헤일 선장 ,헤일", kind: "person" })
    assert.deepEqual(row("Tom Hale"), { term: "Tom Hale", translation: "톰 헤일", aliases: "헤일, 헤일 선장", kind: "person", memo: null })
    assert.deepEqual(ops().at(-1)?.params, { bookId: 1, term: "Tom Hale", translation: "톰 헤일", aliases: "헤일, 헤일 선장", kind: "person" }, "and is logged as it was written")
  })

  test("a save that changes nothing is not a change", async () => {
    const { set, ops } = await fixture()
    set({ term: "ledger", translation: "장부 ", aliases: "원장,치부책", kind: "other" })
    set({ term: "Mara", translation: "마라", aliases: "", kind: "person" })
    assert.deepEqual(ops(), [])
  })

  test("a term is taken away, and undo brings it back as it was", async () => {
    const { writer, row, all, remove } = await fixture()
    const before = all()
    assert.equal(remove({ term: "Mara" }), null)
    assert.equal(row("Mara"), null)
    writer.undo()
    assert.deepEqual(all(), before)
    writer.redo()
    assert.equal(row("Mara"), null)
  })

  test("a term a relation uses is not taken away; the reason is said, and nothing changes", async () => {
    const { all, ops, remove } = await fixture()
    const before = all()
    assert.throws(() => remove({ term: "ledger" }), refused(409, /“ledger”.*relation/))
    assert.throws(() => remove({ term: "nobody" }), refused(404, /“nobody” is not in the glossary/))
    assert.deepEqual([all(), ops()], [before, []])
  })

  test("a writer that says what it saw does not write over what it did not see", async () => {
    const { all, ops, set, remove, row } = await fixture()
    const saw = { translation: "마라", aliases: "", kind: "person" }
    set({ term: "Mara", translation: "메러", aliases: "", kind: "person", was: saw })
    const now = [all(), ops().length]
    assert.throws(() => set({ term: "Mara", translation: "모라", aliases: "", kind: "person", was: saw }), refused(409, /“Mara” changed since it was read/))
    assert.throws(() => remove({ term: "Mara", was: saw }), refused(409, /changed since it was read/))
    // adding one that is there already, or changing one that is not any more
    assert.throws(() => set({ term: "Mara", translation: "모라", aliases: "", kind: "person", was: null }), refused(409, /“Mara” is in the glossary already/))
    assert.throws(() => set({ term: "gone", translation: "감", aliases: "", kind: "other", was: saw }), refused(409, /“gone” is not in the glossary any more/))
    assert.deepEqual([all(), ops().length], now)
    remove({ term: "Mara", was: { translation: "메러", aliases: "", kind: "person" } })
    assert.equal(row("Mara"), null)
    set({ term: "Mara", translation: "마라", aliases: "", kind: "person", was: null })
    assert.equal(ops().at(-1)?.params.was, undefined, "what was seen is not part of the change: redo does not depend on it")
  })

  test("a term that is there but for its case is not added again", async () => {
    const { all, set } = await fixture()
    const before = all()
    assert.throws(() => set({ term: "MARA", translation: "마라" }), refused(409, /“MARA” is in the glossary as “Mara”/))
    assert.deepEqual(all(), before)
    set({ term: "Étienne", translation: "에티엔" })
    assert.throws(() => set({ term: "étienne" }), refused(409, /as “Étienne”/), "letters that are not English ones too")
  })

  test("what is not a glossary entry is refused", async () => {
    const { all, ops, set, remove } = await fixture()
    const before = all()
    for (const bad of [{}, { term: "" }, { term: "  " }, { term: "a\nb" }, { term: "x".repeat(201) }, { term: "x", translation: "가\n나" }, { term: "x", translation: "가".repeat(201) }, { term: "x", kind: "animal" }, { term: "x", extra: 1 }, { term: 3 }, { term: "x", was: {} }])
      assert.throws(() => set(bad), refused(400), JSON.stringify(bad).slice(0, 60))
    assert.throws(() => remove({}), refused(400))
    assert.throws(() => remove({ term: "nobody", was: null }), refused(400), "nothing seen is nothing to take away")
    assert.throws(() => remove({ term: "nobody", was: { translation: "", aliases: "", kind: "other" } }), refused(409, /not in the glossary any more/))
    assert.throws(() => set({ bookId: 99, term: "x" }), refused(404, /book/))
    assert.deepEqual([all(), ops()], [before, []])
  })

  test("the log row is the prototype's: the command, its inverse, no paragraph; Claude's carries its tool call", async () => {
    const { ops, set, remove } = await fixture()
    set({ term: "inspector", translation: "감찰관", kind: "person" })
    set({ term: "inspector", translation: "검사관", kind: "person" }, CLAUDE)
    remove({ term: "inspector" })
    const entry = { bookId: 1, term: "inspector", translation: "감찰관", aliases: "", kind: "person" }
    assert.deepEqual(ops(), [
      { name: "setGlossaryTerm", params: entry, inverse_name: "removeGlossaryWord", inverse_params: { bookId: 1, term: "inspector" }, segment_ids: "[]", actor: "translator", tool_use_id: null },
      { name: "setGlossaryTerm", params: { ...entry, translation: "검사관" }, inverse_name: "setGlossaryTerm", inverse_params: entry, segment_ids: "[]", actor: "agent", tool_use_id: "toolu_test" },
      { name: "removeGlossaryWord", params: { bookId: 1, term: "inspector" }, inverse_name: "setGlossaryTerm", inverse_params: { ...entry, translation: "검사관" }, segment_ids: "[]", actor: "translator", tool_use_id: null },
    ])
  })

  test("undo is refused over a later change to the same term, however it is cased, naming it; another term, or a paragraph, is not in its way", async () => {
    const { writer, row, set } = await fixture()
    set({ term: "Mara", translation: "메러", kind: "person" })
    set({ term: "ledger", translation: "원장", kind: "other" }, CLAUDE)
    writer.execute("updateSegment", { id: 1, targetDoc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "가" }] }] } }, CLAUDE)
    assert.equal(writer.undo()?.name, "setGlossaryTerm")
    assert.equal(row("Mara")?.translation, "마라")
    writer.redo()
    set({ term: "Mara", translation: "모라", kind: "person" }, CLAUDE)
    assert.throws(() => writer.undo(), refused(409, /^Claude changed the glossary term “Mara” after this$/))
    assert.equal(row("Mara")?.translation, "모라")
    // Claude's, taken back by its tool call, opens the way
    assert.equal(writer.undoAgent(["toolu_test"]).length, 3)
    assert.equal(writer.undo()?.name, "setGlossaryTerm")
    assert.equal(row("Mara")?.translation, "마라")
  })

  test("a removal undone after the same word was added under another case is refused, not doubled", async () => {
    const { writer, all, set, remove } = await fixture()
    remove({ term: "Mara" })
    set({ term: "mara", translation: "마라" }, CLAUDE)
    assert.throws(() => writer.undo(), refused(409, /Claude changed the glossary term “mara” after this/))
    assert.deepEqual(all().map((r) => r.term), ["ledger", "mara"])
  })

  test("the change is announced, with no paragraph", async () => {
    const { writer, set } = await fixture()
    const heard: BookChange[] = []
    writer.watch((c) => heard.push(c))
    set({ term: "inspector", translation: "감찰관" })
    writer.undo()
    assert.deepEqual(heard.map((c) => [c.name, c.segmentIds, c.kind, c.actor]), [["setGlossaryTerm", [], "do", "translator"], ["setGlossaryTerm", [], "undo", "translator"]])
  })
})
