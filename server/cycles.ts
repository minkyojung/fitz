// The book's plan to its deadline (docs/cycles.md): its schedule — the deadline, the days of the week worked and the days
// off, kept in `meta` — and the work items the translator puts in weeks. Changed only by commands, unlike the
// translator's principles, which are overwritten unlogged: the log says when the plan changed and how, and ⌘Z takes it
// back (docs/states.md §3). The plan is kept, never worked out: what an item takes in, and whether a draft or a polish is
// done, are read (book.ts readWorkItems).
import type { DatabaseSync } from "node:sqlite"
import { isDeepStrictEqual } from "node:util"

import { z } from "zod"

import { Schedule, WORK_KINDS, Week } from "../shared/protocol.ts"
import { NO_SCHEDULE, RequestError, SCHEDULE_KEYS, readSchedule, readWorkItems, tidySchedule } from "./book.ts"
import { type Command, type Row, getSegment, sent } from "./command-kit.ts"

const SetSchedule = Schedule.partial()

const Kind = z.enum(WORK_KINDS)
const NewItem = z.strictObject({ kind: Kind, chapterId: z.int(), startId: z.int().nullable(), week: Week.nullable(), ord: z.number().optional() })
/** As logged: done again, or brought back by taking back its taking away — the row as it was. */
const LoggedItem = z.strictObject({
  id: z.int(), kind: Kind, chapterId: z.int().nullable(), segmentId: z.int().nullable(), week: Week.nullable(), ord: z.number(),
  state: z.enum(["open", "done", "canceled"]), resolution: z.enum(["finished", "dropped"]).nullable(), closedAt: z.string().nullable(), createdAt: z.string(),
})
const SetItem = z.strictObject({ id: z.int(), startId: z.int().nullable().optional(), week: Week.nullable().optional(), ord: z.number().optional() })
/** `closedAt` only as logged: done again, it is closed when it first was. */
const CloseItem = z.strictObject({ id: z.int(), closedAt: z.string().optional() })
const ItemId = z.strictObject({ id: z.int() })

/** The time now, as the book keeps times (UTC). */
const timeNow = (db: DatabaseSync) => String(db.prepare("SELECT datetime('now') now").get()?.now)
/** A number no work item has or had, as far as the log goes: one taken away is brought back under its own. */
const nextId = (db: DatabaseSync) =>
  1 + Number(db.prepare("SELECT max(id) id FROM (SELECT max(id) id FROM work_item UNION ALL SELECT max(json_extract(params, '$.id')) FROM ops WHERE name IN ('addWorkItem', 'unaddWorkItem'))").get()?.id ?? 0)
/** A place after every item of the week (null: of those in none). */
const lastIn = (db: DatabaseSync, week: string | null) => 1 + Number(db.prepare("SELECT max(ord) ord FROM work_item WHERE week IS ?").get(week)?.ord ?? 0)

const getItem = (db: DatabaseSync, id: number): Row => {
  const row = db.prepare("SELECT * FROM work_item WHERE id = ?").get(id)
  if (!row) throw new RequestError(404, `work item ${id} not found`)
  return row
}
const itemOut = (db: DatabaseSync, id: number) => readWorkItems(db).find((item) => item.id === id)!
/** Its chapter: kept where it starts at the chapter's beginning, otherwise its first paragraph's. */
const chapterOf = (db: DatabaseSync, row: Row) => (row.chapter_id !== null ? Number(row.chapter_id) : Number(getSegment(db, Number(row.segment_id)).chapter_id))
const logged = (row: Row): z.infer<typeof LoggedItem> => LoggedItem.parse({
  id: row.id, kind: row.kind, chapterId: row.chapter_id, segmentId: row.segment_id, week: row.week, ord: row.ord,
  state: row.state, resolution: row.resolution, closedAt: row.closed_at, createdAt: row.created_at,
})

/** The paragraph an item of the chapter is to start at: one of the chapter's, or null for its beginning — where a guide,
 *  the whole chapter's, always starts. */
function startIn(db: DatabaseSync, chapterId: number, kind: string, startId: number | null): number | null {
  if (startId === null) return null
  if (kind === "guide") throw new RequestError(400, "a guide is the whole chapter's: it starts at the chapter's beginning")
  if (Number(getSegment(db, startId).chapter_id) !== chapterId) throw new RequestError(400, `¶${startId} is not in chapter ${chapterId}`)
  return startId
}

/** Refused (409) where another item of the chapter and kind, not dropped, starts at the same place: a chapter is cut once
 *  at a paragraph, and has one guide. */
function refuseTaken(db: DatabaseSync, id: number | null, kind: string, chapterId: number, startId: number | null) {
  const other = db.prepare(
    `SELECT w.id FROM work_item w LEFT JOIN segment s ON s.id = w.segment_id
     WHERE w.id IS NOT ? AND w.kind = ? AND w.state <> 'canceled' AND coalesce(w.chapter_id, s.chapter_id) = ? AND w.segment_id IS ?`,
  ).get(id, kind, chapterId, startId)
  if (other) throw new RequestError(409, `work item ${String(other.id)} of this chapter and kind starts there already`)
}

/** Close an open item: finished (a guide) or dropped. Done again, at the time it first was. */
function closeItem(db: DatabaseSync, params: unknown, name: string, state: "done" | "canceled", resolution: "finished" | "dropped") {
  const p = sent(CloseItem, name, params)
  const cur = getItem(db, p.id)
  if (cur.state !== "open") throw new RequestError(400, `${name}: work item ${p.id} is ${cur.state === "done" ? "finished" : "dropped"}; open it again first`)
  const closedAt = p.closedAt ?? timeNow(db)
  db.prepare("UPDATE work_item SET state = ?, resolution = ?, closed_at = ? WHERE id = ?").run(state, resolution, closedAt, p.id)
  return { result: itemOut(db, p.id), forward: { id: p.id, closedAt }, inverse: { name: "reopenWorkItem", params: { id: p.id } }, segmentIds: [] }
}

export const CYCLES: Record<string, Command> = {
  /** What is not given stays; a deadline of null takes it away. Logged whole, as it then is, with what it was as its
   *  inverse: taken back or done again, the book is put back exactly. */
  setSchedule(db, params) {
    const p = sent(SetSchedule, "setSchedule", params)
    if (p.deadline === undefined && p.workdays === undefined && p.daysOff === undefined) throw new RequestError(400, "setSchedule: nothing to set")
    const was = readSchedule(db)
    const now = tidySchedule({ deadline: p.deadline === undefined ? was.deadline : p.deadline, workdays: p.workdays ?? was.workdays, daysOff: p.daysOff ?? was.daysOff })
    if (isDeepStrictEqual(now, was)) return { result: now, unchanged: true }
    // a part that is as if never set is not kept: taking back the first change leaves `meta` as it was before it
    const keep = (key: string, value: unknown, none: unknown) => {
      if (isDeepStrictEqual(value, none)) db.prepare("DELETE FROM meta WHERE key = ?").run(key)
      else db.prepare("INSERT OR REPLACE INTO meta(key, value) VALUES (?, ?)").run(key, typeof value === "string" ? value : JSON.stringify(value))
    }
    keep(SCHEDULE_KEYS.deadline, now.deadline, NO_SCHEDULE.deadline)
    keep(SCHEDULE_KEYS.workdays, now.workdays, NO_SCHEDULE.workdays)
    keep(SCHEDULE_KEYS.daysOff, now.daysOff, NO_SCHEDULE.daysOff)
    return { result: now, forward: now, inverse: { name: "setSchedule", params: was }, segmentIds: [] }
  },

  /** A work item for a chapter, open, from a paragraph on (null: its beginning), in a week or in none; last in it unless an
   *  order is given. As logged, the row as it was, under its own number. */
  addWorkItem(db, params) {
    let item: z.infer<typeof LoggedItem>
    if (typeof params === "object" && params !== null && "id" in params) item = sent(LoggedItem, "addWorkItem", params)
    else {
      const p = sent(NewItem, "addWorkItem", params)
      if (!db.prepare("SELECT 1 FROM chapter WHERE id = ?").get(p.chapterId)) throw new RequestError(404, `chapter ${p.chapterId} not found`)
      const start = startIn(db, p.chapterId, p.kind, p.startId)
      refuseTaken(db, null, p.kind, p.chapterId, start)
      item = {
        id: nextId(db), kind: p.kind, chapterId: start === null ? p.chapterId : null, segmentId: start, week: p.week, ord: p.ord ?? lastIn(db, p.week),
        state: "open", resolution: null, closedAt: null, createdAt: timeNow(db),
      }
    }
    db.prepare("INSERT INTO work_item(id, kind, chapter_id, segment_id, week, ord, state, resolution, closed_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(item.id, item.kind, item.chapterId, item.segmentId, item.week, item.ord, item.state, item.resolution, item.closedAt, item.createdAt)
    return { result: itemOut(db, item.id), forward: item, inverse: { name: "unaddWorkItem", params: { id: item.id } }, segmentIds: [] }
  },

  /** The way back from adding one, and only that: an item taken out of the plan is dropped, never taken away. */
  unaddWorkItem(db, params) {
    const p = sent(ItemId, "unaddWorkItem", params)
    const cur = getItem(db, p.id)
    db.prepare("DELETE FROM work_item WHERE id = ?").run(p.id)
    return { result: null, forward: { id: p.id }, inverse: { name: "addWorkItem", params: logged(cur) }, segmentIds: [] }
  },

  /** Move an item's cut point (within its chapter), its week or its order; what is not given stays. Into another week,
   *  last in it unless an order is given. */
  setWorkItem(db, params) {
    const p = sent(SetItem, "setWorkItem", params)
    if (p.startId === undefined && p.week === undefined && p.ord === undefined) throw new RequestError(400, "setWorkItem: nothing to set")
    const cur = getItem(db, p.id)
    const chapterId = chapterOf(db, cur)
    const was = { startId: cur.segment_id === null ? null : Number(cur.segment_id), week: cur.week === null ? null : String(cur.week), ord: Number(cur.ord) }
    const startId = p.startId === undefined ? was.startId : startIn(db, chapterId, String(cur.kind), p.startId)
    const week = p.week === undefined ? was.week : p.week
    const said = { startId, week, ord: p.ord ?? (week === was.week ? was.ord : lastIn(db, week)) }
    if (isDeepStrictEqual(said, was)) return { result: itemOut(db, p.id), unchanged: true }
    if (startId !== was.startId && cur.state !== "canceled") refuseTaken(db, p.id, String(cur.kind), chapterId, startId)
    db.prepare("UPDATE work_item SET chapter_id = ?, segment_id = ?, week = ?, ord = ? WHERE id = ?").run(startId === null ? chapterId : null, startId, said.week, said.ord, p.id)
    return { result: itemOut(db, p.id), forward: { id: p.id, ...said }, inverse: { name: "setWorkItem", params: { id: p.id, ...was } }, segmentIds: [] }
  },

  /** Take an open item out of the plan: what it took in goes to the item before it. */
  dropWorkItem: (db, params) => closeItem(db, params, "dropWorkItem", "canceled", "dropped"),

  /** A guide is finished. A draft or a polish is not said to be: it is done when its paragraphs are. */
  finishWorkItem(db, params) {
    const cur = getItem(db, sent(CloseItem, "finishWorkItem", params).id)
    if (cur.kind !== "guide") throw new RequestError(400, `finishWorkItem: a ${String(cur.kind)} is done when its paragraphs are`)
    return closeItem(db, params, "finishWorkItem", "done", "finished")
  },

  /** Open a finished or dropped item again. A dropped one is refused (409) where another has taken its place meanwhile. */
  reopenWorkItem(db, params) {
    const p = sent(ItemId, "reopenWorkItem", params)
    const cur = getItem(db, p.id)
    if (cur.state === "open") throw new RequestError(400, `reopenWorkItem: work item ${p.id} is open`)
    if (cur.state === "canceled") refuseTaken(db, p.id, String(cur.kind), chapterOf(db, cur), cur.segment_id === null ? null : Number(cur.segment_id))
    db.prepare("UPDATE work_item SET state = 'open', resolution = NULL, closed_at = NULL WHERE id = ?").run(p.id)
    return {
      result: itemOut(db, p.id),
      forward: { id: p.id },
      inverse: { name: cur.state === "done" ? "finishWorkItem" : "dropWorkItem", params: { id: p.id, closedAt: String(cur.closed_at) } },
      segmentIds: [],
    }
  },
}
