// The book's plan to its deadline (docs/cycles.md): its schedule is changed by a command, logged, and taken back and done
// again exactly; what is sent wrong is refused; a value the book holds that is not as it may be is read as not set.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { NO_SCHEDULE, openBook, RequestError } from "./book.ts"
import { openWriter } from "./commands.ts"
import { newBook } from "./testing.ts"

describe("the book's schedule", () => {
  let dir: string
  let n = 0
  const open: { close: () => void }[] = []
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-cycles-")) })
  after(() => {
    for (const o of open) o.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const fixture = async () => {
    const path = await newBook(join(dir, `book-${n++}.db`), (db) => db.exec("INSERT INTO chapter(id, book_id, idx, title) VALUES (1, 1, 0, 'One')"))
    const writer = openWriter(path)
    const book = openBook(path)
    const sql = new DatabaseSync(path)
    open.push(writer, book, sql)
    const kept = () => sql.prepare("SELECT key, value FROM meta WHERE key IN ('deadline', 'workdays', 'days_off') ORDER BY key").all().map((r) => ({ ...r }))
    const ops = () => sql.prepare("SELECT name, actor, segment_ids FROM ops ORDER BY id").all().map((r) => ({ ...r }))
    return { writer, book, sql, kept, ops }
  }

  test("is set by a command, logged, and taken back and done again exactly", async () => {
    const { writer, book, kept, ops } = await fixture()
    assert.deepEqual(book.schedule(), NO_SCHEDULE)
    assert.deepEqual(writer.execute("setSchedule", { deadline: "2027-03-20" }), { ...NO_SCHEDULE, deadline: "2027-03-20" })
    // what is not given stays; the lists are kept in order, without repeats
    const PLAN = { deadline: "2027-03-20", workdays: [1, 3, 6], daysOff: ["2026-12-31", "2027-01-01"] }
    assert.deepEqual(writer.execute("setSchedule", { workdays: [6, 1, 3, 1], daysOff: ["2027-01-01", "2026-12-31", "2027-01-01"] }), PLAN)
    assert.deepEqual(book.schedule(), PLAN)
    // the same again is no change: nothing is logged
    assert.deepEqual(writer.execute("setSchedule", { workdays: [3, 6, 1] }), PLAN)
    assert.deepEqual(ops(), [1, 2].map(() => ({ name: "setSchedule", actor: "translator", segment_ids: "[]" })))

    writer.undo()
    assert.deepEqual(book.schedule(), { ...NO_SCHEDULE, deadline: "2027-03-20" })
    writer.undo()
    assert.deepEqual(book.schedule(), NO_SCHEDULE)
    assert.deepEqual(kept(), [], "the book is as it was before")
    writer.redo()
    writer.redo()
    assert.deepEqual(book.schedule(), PLAN)
    // null takes the deadline away; the rest stays
    writer.execute("setSchedule", { deadline: null })
    assert.deepEqual(book.schedule(), { ...PLAN, deadline: null })
  })

  test("refuses what is sent wrong, and changes nothing", async () => {
    const { writer, book, ops } = await fixture()
    for (const params of [{}, { deadline: "2027-02-29" }, { deadline: "2027-3-20" }, { workdays: [] }, { workdays: [0] }, { workdays: [8] }, { daysOff: ["2027-02-30"] }, { deadline: "2027-03-20", weeks: 4 }])
      assert.throws(() => writer.execute("setSchedule", params), (e) => e instanceof RequestError && e.status === 400, JSON.stringify(params))
    assert.deepEqual(book.schedule(), NO_SCHEDULE)
    assert.deepEqual(ops(), [])
  })

  test("reads a part the book holds that is not as it may be as not set, the others as they are, and the rest of the book as before", async () => {
    const { writer, book, sql } = await fixture()
    const chapters = book.listChapters()
    const put = sql.prepare("INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)")
    put.run("deadline", "next March")
    put.run("workdays", "[0, 9]")
    put.run("days_off", "not a list")
    assert.deepEqual(book.schedule(), NO_SCHEDULE)
    put.run("deadline", "2027-03-20")
    assert.deepEqual(book.schedule(), { ...NO_SCHEDULE, deadline: "2027-03-20" })
    assert.deepEqual(book.listChapters(), chapters)
    // a change is made from the schedule as it is read
    assert.deepEqual(writer.execute("setSchedule", { daysOff: ["2027-01-01"] }), { ...NO_SCHEDULE, deadline: "2027-03-20", daysOff: ["2027-01-01"] })
  })
})
