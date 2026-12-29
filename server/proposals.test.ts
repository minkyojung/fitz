// Proposals (docs/proposals.md §4): a text proposed is not the book's until the translator takes it — as it is or
// edited, written as the translator's in the same change, one ⌘Z for both; turned down, it is kept. Over a text changed
// since, it is laid on it where the two changed other words, and is the translator's where they met. What is no longer
// as it was read is refused, and so is what is no way between states. A translation and a note both.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { openBook, RequestError } from "./book.ts"
import { openWriter } from "./commands.ts"
import { newBook } from "./testing.ts"

const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
const refusedWith = (status: number) => (e: unknown) => e instanceof RequestError && e.status === status
const CLAUDE = { actor: "agent", toolUseId: "t1", conversationId: "c1", model: "claude-test" } as const

describe("proposals", () => {
  let dir: string
  let n = 0
  const open: { close: () => void }[] = []
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-proposals-")) })
  after(() => {
    for (const o of open) o.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const fixture = async () => {
    // chapter 1: ¶1 reviewed, ¶2 not translated, ¶3 a draft with the translator's note 39; author's note 38 on ¶1, untranslated
    const path = await newBook(join(dir, `book-${n++}.db`), (db) => {
      db.exec("INSERT INTO chapter(id, book_id, idx, title) VALUES (1, 1, 0, 'One')")
      const segment = db.prepare("INSERT INTO segment(id, chapter_id, idx, page_start, page_end, source_doc, source_text, target_doc, target_text, status) VALUES (?, 1, ?, 1, 1, ?, ?, ?, ?, ?)")
      segment.run(1, 0, JSON.stringify(doc("The inspector came.")), "The inspector came.", JSON.stringify(doc("감독관이 왔다.")), "감독관이 왔다.", "reviewed")
      segment.run(2, 1, JSON.stringify(doc("He saw the pier.")), "He saw the pier.", null, null, "untranslated")
      segment.run(3, 2, JSON.stringify(doc("Night fell.")), "Night fell.", JSON.stringify(doc("밤이 왔다.")), "밤이 왔다.", "draft")
      db.exec(`INSERT INTO note(id, segment_id, kind, body_source, anchored) VALUES (38, 1, 'author', 'See the records.', 1);
        INSERT INTO note(id, segment_id, kind, body_target, anchored) VALUES (39, 3, 'translator', '역주', 1)`)
    })
    const writer = openWriter(path)
    const book = openBook(path)
    const sql = new DatabaseSync(path)
    open.push(writer, book, sql)
    const rows = () => sql.prepare("SELECT * FROM proposal ORDER BY id").all().map((r) => ({ ...r }))
    const row = (id: number) => ({ ...sql.prepare("SELECT * FROM proposal WHERE id = ?").get(id) })
    const ops = () => sql.prepare("SELECT name, actor, segment_ids FROM ops ORDER BY id").all().map((r) => ({ ...r }))
    const paragraph = (id: number) => ({ ...sql.prepare("SELECT target_text, status, version FROM segment WHERE id = ?").get(id) })
    const noteBody = (id: number) => sql.prepare("SELECT body_target FROM note WHERE id = ?").get(id)?.body_target
    /** A paragraph's translator's notes, where each is placed. */
    const translatorNotes = (segmentId: number) => sql.prepare("SELECT id, kind, tgt_exact, tgt_start, body_target FROM note WHERE segment_id = ? AND kind = 'translator' ORDER BY id").all(segmentId).map((r) => ({ ...r }))
    const propose = (params: Record<string, unknown>) => (writer.execute("propose", { origin: "chat", ...params }, CLAUDE) as { id: number }).id
    const refused = (status: number, name: string, params: Record<string, unknown>) => assert.throws(() => writer.execute(name, params), refusedWith(status), `${name} ${JSON.stringify(params)}`)
    return { writer, book, sql, rows, row, ops, paragraph, noteBody, translatorNotes, propose, refused }
  }

  test("a translation proposed is not the book's; taken as it is, it is the translator's draft in the same change, and one ⌘Z takes back both", async () => {
    const { writer, row, ops, paragraph, propose, refused } = await fixture()
    const was = paragraph(1)
    const id = propose({ target: "translation", segmentId: 1, expectVersion: was.version, after: doc("감찰관이 왔다."), quote: "감찰관", why: "The glossary has 감찰관." })
    assert.deepEqual(paragraph(1), was, "the book is as it was")
    const proposed = row(id)
    assert.deepEqual({ ...proposed, created_at: typeof proposed.created_at }, {
      id, target: "translation", segment_id: 1, note_id: null, term: null, base_version: was.version, before: JSON.stringify(doc("감독관이 왔다.")), after: JSON.stringify(doc("감찰관이 왔다.")),
      quote: "감찰관", why: "The glossary has 감찰관.", origin: "chat", state: "open", resolution: null, closed_at: null, result_version: null, created_at: "string",
    })

    assert.equal(writer.execute("acceptProposal", { id }), null)
    const now = paragraph(1)
    assert.deepEqual([now.target_text, now.status], ["감찰관이 왔다.", "draft"], "written, as a draft: confirming it is the translator's")
    assert.deepEqual([row(id).state, row(id).resolution, row(id).result_version, typeof row(id).closed_at], ["done", "accepted", now.version, "string"])
    // one change each, the taking the translator's: the write is in it, not beside it
    assert.deepEqual(ops(), [{ name: "propose", actor: "agent", segment_ids: "[1]" }, { name: "acceptProposal", actor: "translator", segment_ids: "[1]" }])
    // Claude's turn is not taken back over the translator's taking of what it proposed
    assert.throws(() => writer.undoAgent(["t1"]), refusedWith(409))

    writer.undo()
    assert.deepEqual([paragraph(1).target_text, paragraph(1).status], ["감독관이 왔다.", "reviewed"])
    assert.deepEqual([row(id).state, row(id).resolution, row(id).closed_at, row(id).result_version], ["open", null, null, null])
    writer.redo()
    assert.deepEqual([paragraph(1).target_text, row(id).state, row(id).closed_at, row(id).result_version], ["감찰관이 왔다.", "done", proposed.closed_at ?? row(id).closed_at, paragraph(1).version])
    refused(400, "acceptProposal", { id })
    refused(400, "rejectProposal", { id })
    refused(400, "reopenProposal", { id })
    // taken back, the taking and then the proposing: the proposal is gone, as if never made
    writer.undo()
    assert.equal(writer.undoAgent(["t1"]).length, 1)
    assert.equal(Object.keys(row(id)).length, 0)
  })

  test("a translation edited and taken, another turned down and opened again; what is no longer as it was, or no way between states, is refused", async () => {
    const { writer, book, rows, row, paragraph, propose, refused } = await fixture()
    const first = propose({ target: "translation", segmentId: 3, expectVersion: paragraph(3).version, after: doc("밤이 내렸다.") })
    refused(400, "acceptProposal", { id: first, edited: "밤이 깊었다." })
    refused(400, "acceptProposal", { id: first, edited: doc("  ") })
    writer.execute("acceptProposal", { id: first, edited: doc("밤이 깊었다."), expectVersion: paragraph(3).version })
    assert.deepEqual([paragraph(3).target_text, row(first).resolution], ["밤이 깊었다.", "edited"])
    // the text taken is found again by the version it made, whatever comes after
    assert.deepEqual(book.translationAt(3, Number(row(first).result_version)), doc("밤이 깊었다."))

    const second = propose({ target: "translation", segmentId: 3, expectVersion: paragraph(3).version, after: doc("밤이 찾아왔다.") })
    writer.execute("rejectProposal", { id: second })
    assert.deepEqual([row(second).state, row(second).resolution, typeof row(second).closed_at], ["canceled", "rejected", "string"])
    assert.equal(paragraph(3).target_text, "밤이 깊었다.", "turned down, the book is as it was")
    refused(400, "rejectProposal", { id: second })
    refused(400, "acceptProposal", { id: second })
    writer.execute("reopenProposal", { id: second })
    assert.deepEqual([row(second).state, row(second).resolution, row(second).closed_at], ["open", null, null])
    refused(400, "reopenProposal", { id: second })

    // the paragraph's version moved, its translation did not: taken as it stands
    const third = propose({ target: "translation", segmentId: 3, expectVersion: paragraph(3).version, after: doc("밤이 내려앉았다.") })
    writer.execute("updateSegment", { id: 3, status: "reviewed" })
    writer.undo()
    writer.redo()
    writer.execute("acceptProposal", { id: third })
    assert.equal(paragraph(3).target_text, "밤이 내려앉았다.")
    // its translation changed since it was proposed: not taken over it
    writer.execute("updateSegment", { id: 3, targetDoc: doc("밤이 되었다.") })
    refused(409, "acceptProposal", { id: second })
    // proposed over what is no longer there, as what is there, as nothing, or as what may not be
    const v = Number(paragraph(3).version)
    for (const [status, params] of [
      [409, { target: "translation", segmentId: 3, expectVersion: v - 1, after: doc("밤.") }],
      [400, { target: "translation", segmentId: 3, expectVersion: v, after: doc("밤이 되었다.") }],
      [400, { target: "translation", segmentId: 3, expectVersion: v, after: doc(" ") }],
      [404, { target: "translation", segmentId: 99, expectVersion: v, after: doc("밤.") }],
      [400, { target: "translation", segmentId: 3, expectVersion: v, after: doc("밤."), origin: "mail" }],
      [400, { target: "translation", segmentId: 3, expectVersion: v, after: doc("밤."), quote: "" }],
      [400, { target: "paragraph", segmentId: 3, expectVersion: v, after: doc("밤.") }],
    ] as const) assert.throws(() => writer.execute("propose", { origin: "chat", ...params }, CLAUDE), refusedWith(status), JSON.stringify(params))
    refused(404, "acceptProposal", { id: 99 })

    // taken back and done again, all is as it was; a taking makes its version again, where its text is found
    const all = rows()
    const without = (list: Record<string, unknown>[]) => list.map(({ result_version: _, ...rest }) => rest)
    while (writer.undo() !== null);
    while (writer.undoAgent(["t1"]).length);
    assert.deepEqual(rows(), [])
    while (writer.redo({ actor: "agent" }) !== null || writer.redo() !== null);
    assert.deepEqual(without(rows()), without(all))
    assert.deepEqual(book.translationAt(3, Number(row(first).result_version)), doc("밤이 깊었다."))
  })

  test("a note's text proposed: kept of no paragraph, taken over the text it was proposed over, as it is or edited", async () => {
    const { writer, row, ops, noteBody, propose, refused } = await fixture()
    const mine = propose({ target: "note", noteId: 39, was: "역주", after: "새 역주", why: "Clearer." })
    const authors = propose({ target: "note", noteId: 38, was: null, after: "기록을 보라." })
    assert.deepEqual([row(mine).target, row(mine).segment_id, row(mine).note_id, row(mine).base_version, row(mine).before, row(mine).after], ["note", null, 39, null, "역주", "새 역주"])
    assert.equal(row(authors).before, null)
    assert.deepEqual(ops().map((o) => o.segment_ids), ["[3]", "[1]"], "told of the paragraph each note is at")
    assert.throws(() => writer.execute("propose", { target: "note", noteId: 39, was: "다른 글", after: "새 역주", origin: "chat" }, CLAUDE), refusedWith(409))

    refused(400, "acceptProposal", { id: mine, edited: doc("고친 역주") })
    writer.execute("acceptProposal", { id: mine, edited: " 고친 역주 ", was: "역주" })
    assert.deepEqual([noteBody(39), row(mine).resolution, row(mine).result_version], ["고친 역주", "edited", null])
    writer.execute("acceptProposal", { id: authors })
    assert.deepEqual([noteBody(38), row(authors).resolution], ["기록을 보라.", "accepted"])

    // the note changed since it was proposed: not taken over it
    const again = propose({ target: "note", noteId: 39, was: "고친 역주", after: "다시 고친 역주" })
    writer.execute("setNote", { id: 39, body: "번역가가 고친 역주" })
    refused(409, "acceptProposal", { id: again })
    // a translator's note taken away leaves its proposal; it can be turned down, not taken
    writer.execute("deleteNote", { id: 39 })
    refused(404, "acceptProposal", { id: again })
    writer.execute("rejectProposal", { id: again })

    while (writer.undo() !== null);
    assert.deepEqual([noteBody(39), noteBody(38), row(mine).state, row(authors).state, row(again).state], ["역주", null, "open", "open", "open"])
  })

  test("over a translation changed since, laid on it where the two changed other words, the translator's where they met; an edit is made over what was read", async () => {
    const { writer, row, paragraph, noteBody, propose, refused } = await fixture()
    const at = paragraph(1).version
    const word = propose({ target: "translation", segmentId: 1, expectVersion: at, after: doc("감찰관이 왔다.") })
    const place = propose({ target: "translation", segmentId: 1, expectVersion: at, after: doc("감독관이 문 앞에 왔다.") })
    const other = propose({ target: "translation", segmentId: 1, expectVersion: at, after: doc("검사관이 왔다.") })
    writer.execute("acceptProposal", { id: word })
    // the second, over the text the first changed, in other words: both stand
    writer.execute("acceptProposal", { id: place, expectVersion: paragraph(1).version })
    assert.deepEqual([paragraph(1).target_text, paragraph(1).status, row(place).resolution], ["감찰관이 문 앞에 왔다.", "draft", "accepted"])
    // the third changes the word the first did: the translator's
    refused(409, "acceptProposal", { id: other })
    refused(400, "acceptProposal", { id: other, edited: doc("검사관이 문 앞에 왔다.") })
    refused(409, "acceptProposal", { id: other, edited: doc("검사관이 문 앞에 왔다."), expectVersion: at })
    refused(400, "acceptProposal", { id: other, was: "감독관이 왔다." })
    writer.execute("acceptProposal", { id: other, edited: doc("검사관이 문 앞에 왔다."), expectVersion: paragraph(1).version })
    assert.deepEqual([paragraph(1).target_text, row(other).resolution], ["검사관이 문 앞에 왔다.", "edited"])

    // a note's text the same way, over the text read
    writer.execute("setNote", { id: 39, body: "배가 드나드는 곳" })
    const note = propose({ target: "note", noteId: 39, was: "배가 드나드는 곳", after: "배가 드나드는 항구" })
    writer.execute("setNote", { id: 39, body: "큰 배가 드나드는 곳" })
    refused(400, "acceptProposal", { id: note, expectVersion: at })
    refused(409, "acceptProposal", { id: note, was: "배가 드나드는 곳" })
    refused(400, "acceptProposal", { id: note, edited: "큰 배가 드나드는 부두" })
    writer.execute("acceptProposal", { id: note, was: "큰 배가 드나드는 곳" })
    assert.deepEqual([noteBody(39), row(note).resolution], ["큰 배가 드나드는 항구", "accepted"])

    // all taken back, each text is as it was; done again, as it was taken
    while (writer.undo() !== null);
    assert.deepEqual([paragraph(1).target_text, paragraph(1).status], ["감독관이 왔다.", "reviewed"])
    while (writer.redo() !== null);
    assert.deepEqual([paragraph(1).target_text, noteBody(39)], ["검사관이 문 앞에 왔다.", "큰 배가 드나드는 항구"])
  })

  test("a new note proposed at some words: taken there as the translator's, where the words are once in the translation now; taken back, the note is gone", async () => {
    const { writer, row, paragraph, translatorNotes: notesOf, propose, refused } = await fixture()
    const at = Number(paragraph(1).version)
    const id = propose({ target: "new_note", segmentId: 1, expectVersion: at, quote: "감독관", after: "검사하는 관리." })
    assert.deepEqual([row(id).target, row(id).segment_id, row(id).note_id, row(id).quote, row(id).after], ["new_note", 1, null, "감독관", "검사하는 관리."])
    // where to be is words found once in the translation read
    for (const [status, params] of [
      [400, { target: "new_note", segmentId: 1, expectVersion: at, quote: "없는 말", after: "x" }],
      [400, { target: "new_note", segmentId: 1, expectVersion: at, quote: "감독관이\n", after: "x" }],
      [409, { target: "new_note", segmentId: 1, expectVersion: at - 1, quote: "감독관", after: "x" }],
      [400, { target: "new_note", segmentId: 1, expectVersion: at, after: "x" }],
    ] as const) assert.throws(() => writer.execute("propose", { origin: "chat", ...params }, CLAUDE), refusedWith(status), JSON.stringify(params))

    // the translation changed elsewhere since: the words are there once, and it is placed at them
    writer.execute("updateSegment", { id: 1, targetDoc: doc("어제 감독관이 왔다.") })
    refused(400, "acceptProposal", { id, edited: "고친 주" })
    writer.execute("acceptProposal", { id, expectVersion: paragraph(1).version })
    const [made] = notesOf(1)
    assert.deepEqual([made!.tgt_exact, made!.tgt_start, made!.body_target, made!.kind], ["감독관", 3, "검사하는 관리.", "translator"])
    assert.deepEqual([row(id).state, row(id).resolution, row(id).note_id], ["done", "accepted", made!.id])
    // taken back, the note is gone and the proposal is of none again; done again, it is back under its number
    writer.undo()
    assert.deepEqual([notesOf(1).length, row(id).state, row(id).note_id], [0, "open", null])
    writer.redo()
    assert.deepEqual([notesOf(1)[0]!.id, row(id).note_id], [made!.id, made!.id])

    // the words gone since, or there twice: no place to be at
    const gone = propose({ target: "new_note", segmentId: 1, expectVersion: paragraph(1).version, quote: "어제", after: "그 전날." })
    writer.execute("updateSegment", { id: 1, targetDoc: doc("감독관이 왔다.") })
    refused(409, "acceptProposal", { id: gone })
    writer.execute("updateSegment", { id: 1, targetDoc: doc("어제 감독관이 왔다. 어제였다.") })
    refused(409, "acceptProposal", { id: gone })
  })

  test("a glossary term's entry proposed: taken whole over the entry it was proposed over, as the translator's; a new term too; changed since, it is the translator's", async () => {
    const { writer, sql, row, ops, propose, refused } = await fixture()
    const entry = (term: string) => ({ ...sql.prepare("SELECT translation, aliases, kind FROM glossary WHERE term = ?").get(term) })
    writer.execute("setGlossaryTerm", { bookId: 1, term: "inspector", translation: "감찰관", aliases: "검사관", kind: "person" })
    const was = { translation: "감찰관", aliases: "검사관", kind: "person" } as const
    const change = propose({ target: "term", term: "inspector", was, after: { translation: "감독관", aliases: " 검사관 , 감찰관 ", kind: "person" }, why: "As the author uses it." })
    assert.deepEqual([row(change).term, row(change).segment_id, JSON.parse(String(row(change).before)), JSON.parse(String(row(change).after))], ["inspector", null, was, { translation: "감독관", aliases: "검사관, 감찰관", kind: "person" }])
    const fresh = propose({ target: "term", term: "harbour", was: null, after: { translation: "항구", aliases: "", kind: "place" } })
    for (const [status, params] of [
      [409, { target: "term", term: "inspector", was: null, after: was }],
      [409, { target: "term", term: "inspector", was: { ...was, translation: "검사관" }, after: was }],
      [400, { target: "term", term: "inspector", was, after: was }],
    ] as const) assert.throws(() => writer.execute("propose", { origin: "chat", ...params }, CLAUDE), refusedWith(status), JSON.stringify(params))

    writer.execute("acceptProposal", { id: change })
    assert.deepEqual(entry("inspector"), { translation: "감독관", aliases: "검사관, 감찰관", kind: "person" })
    writer.execute("acceptProposal", { id: fresh, edited: { translation: "항만", aliases: "", kind: "place" }, was: null })
    assert.deepEqual([entry("harbour"), row(fresh).resolution], [{ translation: "항만", aliases: "", kind: "place" }, "edited"])
    assert.deepEqual(ops().slice(-2).map((o) => [o.name, o.actor]), [["acceptProposal", "translator"], ["acceptProposal", "translator"]])

    // the entry changed since: not taken over it; an edit says the entry it was made over
    const other = propose({ target: "term", term: "inspector", was: { translation: "감독관", aliases: "검사관, 감찰관", kind: "person" }, after: { translation: "조사관", aliases: "", kind: "person" } })
    writer.execute("setGlossaryTerm", { bookId: 1, term: "inspector", translation: "감시관", aliases: "", kind: "person" })
    refused(409, "acceptProposal", { id: other })
    refused(400, "acceptProposal", { id: other, edited: { translation: "조사관", aliases: "", kind: "person" } })
    refused(409, "acceptProposal", { id: other, edited: { translation: "조사관", aliases: "", kind: "person" }, was: { translation: "감독관", aliases: "", kind: "person" } })
    refused(400, "acceptProposal", { id: other, expectVersion: 1 })

    // all taken back: the glossary as it was, a new term gone
    while (writer.undo() !== null);
    assert.deepEqual([entry("inspector"), entry("harbour")], [{}, {}])
    assert.deepEqual([row(change).state, row(fresh).state], ["open", "open"])
  })

  test("a translation proposed goes with its paragraph through a merge and back; over a paragraph changed by it, it is not taken", async () => {
    const { writer, row, paragraph, propose, refused } = await fixture()
    const id = propose({ target: "translation", segmentId: 2, expectVersion: paragraph(2).version, after: doc("그는 부두를 보았다.") })
    assert.equal(row(id).before, null, "there was no translation")
    writer.execute("mergeWithNext", { id: 1 })
    assert.equal(row(id).segment_id, 1)
    refused(409, "acceptProposal", { id })
    writer.undo()
    assert.equal(row(id).segment_id, 2)
  })
})
