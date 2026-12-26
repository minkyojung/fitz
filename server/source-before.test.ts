// A paragraph whose source changed under its translation when the book moved to another edition (server/resync): the
// page is given the source as it was, until the translator has looked at the change — a change to the book, taken back
// as any other (server/triage.ts).
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { answer } from "./answer.ts"
import { RequestError, openBook } from "./book.ts"
import { openWriter } from "./commands.ts"
import { openSettings } from "./settings.ts"
import { stubAccount } from "./agent/stub-session.ts"
import { openAbout } from "./about.ts"
import { openAppearance } from "./appearance.ts"
import { newBook } from "./testing.ts"

const doc = (text: string) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })

describe("the source a paragraph had before", () => {
  let dir: string
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-source-before-")) })
  after(() => rmSync(dir, { recursive: true, force: true }))

  test("it is given where it is flagged and not yet looked at; looking at it is logged and taken back, and moves no paragraph's version", async () => {
    const path = await newBook(join(dir, "book.db"), (db) => {
      db.exec("INSERT INTO chapter(id, book_id, idx, title) VALUES (1, 1, 0, 'One'), (2, 1, 1, 'Two')")
      const insert = db.prepare("INSERT INTO segment(id, chapter_id, idx, page_start, page_end, source_doc, source_text, target_doc, target_text, status) VALUES (?, ?, ?, 1, 1, ?, ?, ?, '번역', 'draft')")
      for (const [id, chapter, idx, text] of [[1, 1, 0, "He had forty men."], [2, 1, 1, "The same as ever."], [3, 1, 2, "She wrote from Bourbon Street."], [4, 2, 0, "Nothing here changed."]] as const) insert.run(id, chapter, idx, doc(text), text, doc("번역"))
    })
    const seed = new DatabaseSync(path)
    seed.exec("INSERT INTO source_before(segment_id, source_text, flagged) VALUES (1, 'He has forty men.', 1), (2, 'The same as ever.', 0), (3, 'She wrote from Royal Street.', 1)")
    seed.close()

    const library = { book: openBook(path), writer: openWriter(path), settings: openSettings(join(dir, "settings.json")), claude: stubAccount(), appearance: openAppearance(null), about: openAbout({ dbPath: "book.db", backupDir: "backups", logFile: null, shell: null }) }
    const sql = new DatabaseSync(path, { readOnly: true })
    try {
      const before = () => answer(library, "listSegments", { chapterId: 1 }).map((s) => s.sourceBefore)
      assert.deepEqual(before(), ["He has forty men.", null, "She wrote from Royal Street."])
      assert.deepEqual(answer(library, "listChapters", {}).map((c) => c.sourceChangedCount), [2, 0])

      const versions = () => sql.prepare("SELECT version FROM segment ORDER BY id").all().map((r) => r.version)
      const ops = () => sql.prepare("SELECT name, segment_ids FROM ops ORDER BY id").all().map((r) => ({ ...r }))
      const seenAt = (id: number) => sql.prepare("SELECT seen_at FROM source_before WHERE segment_id = ?").get(id)?.seen_at
      const was = versions()
      assert.equal(answer(library, "seenSourceChange", { id: 1 }), null)
      assert.deepEqual(before(), [null, null, "She wrote from Royal Street."])
      assert.deepEqual(answer(library, "listChapters", {}).map((c) => c.sourceChangedCount), [1, 0])
      // the source as it was stays in the book; only that it was looked at is new
      const kept = sql.prepare("SELECT source_text, flagged, seen_at FROM source_before WHERE segment_id = 1").get()!
      assert.equal(kept.source_text, "He has forty men.")
      assert.match(String(kept.seen_at), /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/)
      assert.deepEqual(ops(), [{ name: "seeSourceChange", segment_ids: "[1]" }])
      assert.deepEqual(versions(), was)
      // taken back, it is to be looked at again; done again, it was looked at when it first was
      library.writer.undo()
      assert.deepEqual(before(), ["He has forty men.", null, "She wrote from Royal Street."])
      library.writer.redo()
      assert.equal(seenAt(1), kept.seen_at)

      // said twice, or of a paragraph with nothing to look at, it changes nothing; of none, it is refused
      answer(library, "seenSourceChange", { id: 1 })
      answer(library, "seenSourceChange", { id: 4 })
      assert.equal(seenAt(1), kept.seen_at)
      assert.equal(ops().length, 1)
      assert.throws(() => answer(library, "seenSourceChange", { id: 99 }), (e) => e instanceof RequestError && e.status === 404)

      // one looked at is opened again; one not looked at, or with nothing to look at, is refused
      assert.equal(answer(library, "reopenSourceChange", { id: 1 }), null)
      assert.deepEqual(before(), ["He has forty men.", null, "She wrote from Royal Street."])
      for (const [id, status] of [[1, 400], [3, 400], [4, 404], [99, 404]] as const)
        assert.throws(() => answer(library, "reopenSourceChange", { id }), (e) => e instanceof RequestError && e.status === status, `¶${id}`)
      library.writer.undo()
      assert.equal(seenAt(1), kept.seen_at)

      // a paragraph joined to the one before goes, and so does the source it had; the joining taken back, it is back
      const rows = () => sql.prepare("SELECT * FROM source_before ORDER BY segment_id").all().map((r) => ({ ...r }))
      const all = rows()
      library.writer.execute("mergeWithNext", { id: 2 })
      assert.deepEqual(rows(), all.filter((r) => r.segment_id !== 3))
      library.writer.undo()
      assert.deepEqual(rows(), all)
    } finally {
      sql.close()
      library.book.close()
      library.writer.close()
    }
  })
})
