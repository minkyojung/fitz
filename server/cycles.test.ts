// The book's plan to its deadline (docs/cycles.md): its schedule and its work items are changed by commands, logged, and
// taken back and done again exactly; what is sent wrong is refused; a schedule the book holds that is not as it may be is
// read as not set; what a work item takes in follows its cut point through a split and a merge.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import type { Segment, WorkItem } from "../shared/protocol.ts"
import { NO_SCHEDULE, openBook, RequestError } from "./book.ts"
import { openWriter } from "./commands.ts"
import { newBook } from "./testing.ts"

const MONDAY = "2026-12-28"
const NEXT_MONDAY = "2027-01-04"
const docOf = (text: string) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
const refusedWith = (status: number) => (e: unknown) => e instanceof RequestError && e.status === status

describe("the plan to the deadline", () => {
  let dir: string
  let n = 0
  const open: { close: () => void }[] = []
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-cycles-")) })
  after(() => {
    for (const o of open) o.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const fixture = async () => {
    // chapter 1: ¶1–¶5, chapter 2: ¶6, ¶7
    const path = await newBook(join(dir, `book-${n++}.db`), (db) => {
      db.exec("INSERT INTO chapter(id, book_id, idx, title) VALUES (1, 1, 0, 'One'), (2, 1, 1, 'Two')")
      const segment = db.prepare("INSERT INTO segment(id, chapter_id, idx, page_start, page_end, source_doc, source_text, status) VALUES (?, ?, ?, 1, 1, ?, ?, 'untranslated')")
      ;["alpha one", "beta two", "gamma three", "delta four", "epsilon five", "zeta six", "eta seven"].forEach((text, i) => segment.run(i + 1, i < 5 ? 1 : 2, i < 5 ? i : i - 5, docOf(text), text))
    })
    const writer = openWriter(path)
    const book = openBook(path)
    const sql = new DatabaseSync(path)
    open.push(writer, book, sql)
    const kept = () => sql.prepare("SELECT key, value FROM meta WHERE key IN ('deadline', 'workdays', 'days_off') ORDER BY key").all().map((r) => ({ ...r }))
    const ops = () => sql.prepare("SELECT name, actor, segment_ids FROM ops ORDER BY id").all().map((r) => ({ ...r }))
    const run = (name: string, params: Record<string, unknown>) => writer.execute(name, params) as WorkItem
    const refused = (status: number, name: string, params: Record<string, unknown>) => assert.throws(() => writer.execute(name, params), refusedWith(status), `${name} ${JSON.stringify(params)}`)
    return { writer, book, sql, kept, ops, run, refused }
  }

  test("the schedule is set by a command, logged, and taken back and done again exactly", async () => {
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

  test("a schedule sent wrong is refused, and nothing changes", async () => {
    const { writer, book, ops } = await fixture()
    for (const params of [{}, { deadline: "2027-02-29" }, { deadline: "2027-3-20" }, { workdays: [] }, { workdays: [0] }, { workdays: [8] }, { daysOff: ["2027-02-30"] }, { deadline: "2027-03-20", weeks: 4 }])
      assert.throws(() => writer.execute("setSchedule", params), refusedWith(400), JSON.stringify(params))
    assert.deepEqual(book.schedule(), NO_SCHEDULE)
    assert.deepEqual(ops(), [])
  })

  test("a part of the schedule that is not as it may be is read as not set, the others as they are, and the rest of the book as before", async () => {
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

  test("work items cut a chapter at their starts, each kind on its own; a split or a merge moves only a cut point, and is taken back", async () => {
    const { writer, book, run } = await fixture()
    const add = (kind: string, startId: number | null) => run("addWorkItem", { kind, chapterId: 1, startId, week: null })
    const a = add("draft", null)
    const b = add("draft", 3)
    const p = add("polish", 2)
    const g = add("guide", null)
    const covers = () => Object.fromEntries(book.workItems().map((w) => [w.id, [w.startId, w.covers?.first, w.covers?.last]]))
    const cut = { [a.id]: [null, 1, 2], [b.id]: [3, 3, 5], [p.id]: [2, 2, 5], [g.id]: [null, 1, 5] }
    assert.deepEqual(covers(), cut)
    // the cut paragraph split: the cut stays on its head, its tail in the same item; the last one split: its tail too
    writer.execute("splitSegment", { id: 3, offset: 6 })
    const [, tail] = writer.execute("splitSegment", { id: 5, offset: 8 }) as Segment[]
    assert.deepEqual(covers()[b.id], [3, 3, tail!.id])
    // the cut paragraph joined to the one before: the cut moves to the joined paragraph
    writer.execute("mergeWithNext", { id: 2 })
    assert.deepEqual(covers(), { [a.id]: [null, 1, 1], [b.id]: [2, 2, tail!.id], [p.id]: [2, 2, tail!.id], [g.id]: [null, 1, tail!.id] })
    for (let i = 0; i < 3; i++) writer.undo()
    assert.deepEqual(covers(), cut)
    // two cuts a merge brings onto one paragraph: the one made first takes it in, the other nothing
    const c = add("draft", 4)
    writer.execute("mergeWithNext", { id: 3 })
    assert.deepEqual([covers()[b.id], covers()[c.id]], [[3, 3, 5], [3, undefined, undefined]])
  })

  test("a work item is dropped and opened again, a guide finished; what is no way between them is refused; all of it is taken back and done again exactly", async () => {
    const { writer, book, sql, run, refused } = await fixture()
    const rows = () => sql.prepare("SELECT * FROM work_item ORDER BY id").all().map((r) => ({ ...r }))
    const a = run("addWorkItem", { kind: "draft", chapterId: 1, startId: null, week: null })
    const b = run("addWorkItem", { kind: "draft", chapterId: 1, startId: 3, week: null })
    // dropped, what it took in goes to the one before
    const dropped = run("dropWorkItem", { id: b.id })
    assert.deepEqual([dropped.state, dropped.resolution, dropped.covers, typeof dropped.closedAt], ["canceled", "dropped", null, "string"])
    assert.deepEqual(book.workItems().find((w) => w.id === a.id)?.covers, { first: 1, last: 5 })
    refused(400, "dropWorkItem", { id: b.id })
    refused(400, "reopenWorkItem", { id: a.id })
    refused(400, "finishWorkItem", { id: a.id })
    // another takes its place: it cannot be opened again until that one goes
    const c = run("addWorkItem", { kind: "draft", chapterId: 1, startId: 3, week: null })
    refused(409, "reopenWorkItem", { id: b.id })
    run("dropWorkItem", { id: c.id })
    const opened = run("reopenWorkItem", { id: b.id })
    assert.deepEqual([opened.state, opened.resolution, opened.closedAt, opened.covers], ["open", null, null, { first: 3, last: 5 }])
    // a chapter has one guide; finished, it is opened again before it is dropped
    const g = run("addWorkItem", { kind: "guide", chapterId: 1, startId: null, week: null })
    refused(409, "addWorkItem", { kind: "guide", chapterId: 1, startId: null, week: null })
    assert.equal(run("finishWorkItem", { id: g.id }).resolution, "finished")
    refused(400, "dropWorkItem", { id: g.id })
    run("reopenWorkItem", { id: g.id })
    run("finishWorkItem", { id: g.id })

    const planned = rows()
    while (writer.undo() !== null);
    assert.deepEqual(rows(), [])
    while (writer.redo() !== null);
    assert.deepEqual(rows(), planned)
  })

  test("a work item sent wrong is refused; one is moved by week, order and cut point", async () => {
    const { book, ops, run, refused } = await fixture()
    refused(400, "addWorkItem", { kind: "draft", chapterId: 1, startId: null, week: "2026-12-29" })
    refused(400, "addWorkItem", { kind: "draft", chapterId: 1, startId: 6, week: null })
    refused(400, "addWorkItem", { kind: "guide", chapterId: 1, startId: 3, week: null })
    refused(404, "addWorkItem", { kind: "draft", chapterId: 9, startId: null, week: null })
    refused(404, "addWorkItem", { kind: "draft", chapterId: 1, startId: 99, week: null })
    assert.deepEqual(ops(), [])

    const a = run("addWorkItem", { kind: "draft", chapterId: 1, startId: null, week: MONDAY })
    const b = run("addWorkItem", { kind: "draft", chapterId: 2, startId: null, week: MONDAY })
    const g = run("addWorkItem", { kind: "guide", chapterId: 1, startId: null, week: null })
    const later = run("addWorkItem", { kind: "polish", chapterId: 1, startId: null, week: NEXT_MONDAY })
    const backlog = run("addWorkItem", { kind: "guide", chapterId: 2, startId: null, week: null })
    // into a week, last in it; or to a place in it. The weeks in order, then those in none
    assert.equal(run("setWorkItem", { id: g.id, week: MONDAY }).ord, 3)
    run("setWorkItem", { id: a.id, ord: 2.5 })
    assert.deepEqual(book.workItems().map((w) => w.id), [b.id, a.id, g.id, later.id, backlog.id])
    // a cut point moves within its chapter; a guide has none
    assert.deepEqual(run("setWorkItem", { id: b.id, startId: 7 }).covers, { first: 7, last: 7 })
    refused(400, "setWorkItem", { id: b.id, startId: 3 })
    refused(400, "setWorkItem", { id: g.id, startId: 3 })
    refused(400, "setWorkItem", { id: b.id })
    const back = run("setWorkItem", { id: b.id, startId: null })
    assert.deepEqual([back.chapterId, back.startId, back.covers], [2, null, { first: 6, last: 7 }])
  })

  test("the cycle holds the plan against what is done: the book's and each item's words, what is carried over, this week's share, what the plan leaves out", async () => {
    const { writer, book, sql, run } = await fixture()
    const TODAY = "2026-12-30" // a Wednesday
    const none = book.cycle(TODAY)
    assert.deepEqual([none.deadline, none.workdaysLeft, none.plan.afterDeadline], [null, null, null])

    writer.execute("setSchedule", { deadline: "2027-01-08", daysOff: ["2027-01-01"] })
    const translate = (id: number, status?: string) => writer.execute("updateSegment", { id, targetDoc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "번역" }] }] }, ...(status ? { status } : {}) })
    translate(1, "reviewed")
    translate(2)
    translate(3)
    writer.undo()
    // the changes' times, in UTC: ¶1's at midnight in Korea thirteen days before, ¶2's a second before it, ¶3's (taken back) in the days counted
    const at = sql.prepare("UPDATE ops SET created_at = ? WHERE name = 'updateSegment' AND json_extract(params, '$.id') = ?")
    at.run("2026-12-16 15:00:00", 1)
    at.run("2026-12-16 14:59:59", 2)
    at.run("2026-12-29 03:00:00", 3)
    const a = run("addWorkItem", { kind: "draft", chapterId: 1, startId: null, week: "2026-12-28" })
    const b = run("addWorkItem", { kind: "draft", chapterId: 2, startId: 7, week: "2026-12-21" })
    const p = run("addWorkItem", { kind: "polish", chapterId: 1, startId: null, week: "2027-01-11" })
    const g = run("addWorkItem", { kind: "guide", chapterId: 1, startId: null, week: null })

    const { items, ...cycle } = book.cycle(TODAY)
    assert.deepEqual(cycle, {
      today: TODAY,
      week: "2026-12-28",
      deadline: "2027-01-08",
      // Wednesday and Thursday; the Friday off; the next week's five
      workdaysLeft: 7,
      book: { words: 14, drafted: 4, polished: 2 },
      // ¶3–¶5 of this week's draft, and ¶7 of last week's; Wednesday and Thursday
      thisWeek: { wordsLeft: 8, workdaysLeft: 2 },
      // ¶6 in no draft; chapter 2 in no polish, and with no guide; the guide in no week; the polish after the deadline's week
      plan: { undraftedOutside: 2, unpolishedOutside: 4, chaptersWithoutGuide: 1, unscheduled: 1, afterDeadline: 1 },
      // ¶1 only: drafted and polished at once
      pace: { workdays: 10, drafted: 2, polished: 2 },
    })
    // by week: last week's, this week's, the polish's, then the guide in none
    assert.deepEqual(items.map((w) => [w.id, w.words, w.doneWords, w.done, w.carried, w.next]), [
      [b.id, 2, 0, false, true, 7],
      [a.id, 10, 4, false, false, 3],
      [p.id, 10, 2, false, false, 2],
      [g.id, 0, 0, false, false, null],
    ])

    // a draft is done when its paragraphs are, a guide when it is finished
    translate(7)
    run("finishWorkItem", { id: g.id })
    const after = book.cycle(TODAY)
    assert.deepEqual(after.items.filter((w) => w.id === b.id || w.id === g.id).map((w) => [w.done, w.carried, w.next]), [[true, false, null], [true, false, null]])
    assert.deepEqual([after.thisWeek.wordsLeft, after.plan.unscheduled], [6, 0])
  })
})
