// Triage (docs/triage.md): what the translator leaves as it is is kept by a command, logged, opened again and taken back
// exactly; what is no longer as it was read, or no way between states, is refused; a check left as it is goes with its
// paragraph, an author's note's is the note's own.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { openBook, RequestError } from "./book.ts"
import { openWriter } from "./commands.ts"
import { newBook } from "./testing.ts"

const docOf = (text: string) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
const refusedWith = (status: number) => (e: unknown) => e instanceof RequestError && e.status === status

describe("Triage", () => {
  let dir: string
  let n = 0
  const open: { close: () => void }[] = []
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-triage-")) })
  after(() => {
    for (const o of open) o.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const fixture = async () => {
    // chapter 1: ¶1–¶3, translated. Note 37 is an author's with no place, 38 an author's tied to ¶1, 39 the translator's.
    const path = await newBook(join(dir, `book-${n++}.db`), (db) => {
      db.exec("INSERT INTO chapter(id, book_id, idx, title) VALUES (1, 1, 0, 'One')")
      const segment = db.prepare("INSERT INTO segment(id, chapter_id, idx, page_start, page_end, source_doc, source_text, target_doc, target_text, status) VALUES (?, 1, ?, 1, 1, ?, ?, ?, ?, 'draft')")
      ;["The inspector came.", "He saw the pier.", "Night fell."].forEach((text, i) => segment.run(i + 1, i, docOf(text), text, docOf(`번역 ${i + 1}`), `번역 ${i + 1}`))
      db.exec(`INSERT INTO note(id, segment_id, kind, body_source, anchored) VALUES (37, 2, 'author', 'See the port records.', 0), (38, 1, 'author', 'A man of the yard.', 1);
        INSERT INTO note(id, segment_id, kind, body_target, anchored) VALUES (39, 3, 'translator', '역주', 1)`)
    })
    const writer = openWriter(path)
    const book = openBook(path)
    const sql = new DatabaseSync(path)
    open.push(writer, book, sql)
    const rows = () => sql.prepare("SELECT * FROM issue ORDER BY id").all().map((r) => ({ ...r }))
    const ops = () => sql.prepare("SELECT name, segment_ids FROM ops ORDER BY id").all().map((r) => ({ ...r }))
    const version = (id: number) => Number(sql.prepare("SELECT version FROM segment WHERE id = ?").get(id)?.version)
    const refused = (status: number, name: string, params: Record<string, unknown>) => assert.throws(() => writer.execute(name, params), refusedWith(status), `${name} ${JSON.stringify(params)}`)
    return { writer, book, sql, rows, ops, version, refused }
  }

  test("something left as it is is kept by a command, opened again and left again; what is no way between them is refused; all of it is taken back and done again exactly", async () => {
    const { writer, rows, ops, version, refused } = await fixture()
    // an author's note with no place: kept of no paragraph, at no version
    assert.equal(writer.execute("keepIssue", { kind: "note", ref: "note:37" }), null)
    const [note] = rows()
    assert.deepEqual({ ...note, closed_at: typeof note!.closed_at, created_at: typeof note!.created_at }, { id: 1, kind: "note", segment_id: null, ref: "note:37", version: null, state: "canceled", resolution: "kept", closed_at: "string", created_at: "string" })
    refused(400, "keepIssue", { kind: "note", ref: "note:37" })
    // what a check found: kept at the version the paragraph was read at
    const v2 = version(2)
    writer.execute("keepIssue", { kind: "check", segmentId: 2, ref: "term:inspector", version: v2 })
    assert.deepEqual(rows().map((r) => [r.kind, r.segment_id, r.ref, r.version, r.state]), [["note", null, "note:37", null, "canceled"], ["check", 2, "term:inspector", v2, "canceled"]])
    refused(400, "keepIssue", { kind: "check", segmentId: 2, ref: "term:inspector", version: v2 })
    assert.deepEqual(ops(), [{ name: "keepIssue", segment_ids: "[]" }, { name: "keepIssue", segment_ids: "[2]" }])

    // opened again: open, at no version; left again: the same row
    writer.execute("reopenIssue", { id: 2 })
    assert.deepEqual([rows()[1]!.state, rows()[1]!.resolution, rows()[1]!.closed_at, rows()[1]!.version], ["open", null, null, null])
    refused(400, "reopenIssue", { id: 2 })
    writer.execute("keepIssue", { kind: "check", segmentId: 2, ref: "term:inspector", version: v2 })
    assert.deepEqual(rows().map((r) => [r.id, r.state, r.version]), [[1, "canceled", null], [2, "canceled", v2]])
    // the paragraph changed: the same thing found in it again is another, left at its own version; the first stays
    writer.execute("updateSegment", { id: 2, targetDoc: JSON.parse(docOf("번역 둘")) })
    refused(409, "keepIssue", { kind: "check", segmentId: 2, ref: "term:inspector", version: v2 })
    writer.execute("keepIssue", { kind: "check", segmentId: 2, ref: "term:inspector", version: version(2) })
    assert.deepEqual(rows().map((r) => [r.id, r.segment_id, r.version]), [[1, null, null], [2, 2, v2], [3, 2, version(2)]])

    const left = rows()
    while (writer.undo() !== null);
    assert.deepEqual(rows(), [])
    while (writer.redo() !== null);
    assert.deepEqual(rows(), left)
  })

  test("what is sent wrong, or is no longer as it was read, is refused, and nothing changes", async () => {
    const { rows, ops, version, refused } = await fixture()
    const v1 = version(1)
    for (const params of [
      { kind: "note", ref: "term:inspector" },
      { kind: "note", ref: "note:0" },
      { kind: "note", ref: "note:37", segmentId: 2 },
      { kind: "check", segmentId: 1, ref: "inspector", version: v1 },
      { kind: "check", segmentId: 1, ref: "term:", version: v1 },
      { kind: "check", segmentId: 1, ref: "term:inspector" },
      { kind: "memo", ref: "note:37" },
    ]) refused(400, "keepIssue", params)
    // the translator's note never comes into Triage; one tied to a paragraph is no longer there
    refused(400, "keepIssue", { kind: "note", ref: "note:39" })
    refused(409, "keepIssue", { kind: "note", ref: "note:38" })
    refused(404, "keepIssue", { kind: "note", ref: "note:99" })
    refused(404, "keepIssue", { kind: "check", segmentId: 99, ref: "term:inspector", version: v1 })
    refused(409, "keepIssue", { kind: "check", segmentId: 1, ref: "term:inspector", version: v1 - 1 })
    refused(404, "reopenIssue", { id: 1 })
    assert.deepEqual([rows(), ops()], [[], []])
  })

  test("a check left as it is goes with its paragraph through a merge and back; an author's note's is the note's own", async () => {
    const { writer, rows, version } = await fixture()
    writer.execute("keepIssue", { kind: "check", segmentId: 3, ref: "note:39", version: version(3) })
    writer.execute("keepIssue", { kind: "note", ref: "note:37" })
    const where = () => rows().map((r) => [r.ref, r.segment_id])
    writer.execute("mergeWithNext", { id: 2 })
    assert.deepEqual(where(), [["note:39", 2], ["note:37", null]])
    writer.undo()
    assert.deepEqual(where(), [["note:39", 3], ["note:37", null]])
    // a split leaves it on the head, whose version is another now
    writer.execute("splitSegment", { id: 3, offset: 6 })
    assert.deepEqual(where(), [["note:39", 3], ["note:37", null]])
  })
})
