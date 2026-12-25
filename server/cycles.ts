// The book's plan to its deadline (docs/cycles.md). For now its schedule: the deadline, the days of the week worked and
// the days off, kept in `meta`. Changed only by a command, unlike the translator's principles, which are overwritten
// unlogged: the log says when the plan changed and how, and ⌘Z takes it back (docs/states.md §3).
import { isDeepStrictEqual } from "node:util"

import { Schedule } from "../shared/protocol.ts"
import { NO_SCHEDULE, RequestError, SCHEDULE_KEYS, readSchedule, tidySchedule } from "./book.ts"
import { type Command, sent } from "./command-kit.ts"

const SetSchedule = Schedule.partial()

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
}
