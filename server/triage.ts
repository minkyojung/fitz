// Triage (docs/triage.md): what came into the book is read where it is — a paragraph's source changed by another
// edition, an author's note with no place, what the checks found in Claude's translation — and only what the translator
// did with it from the list is kept: that a source change was looked at (`source_before.seen_at`), and what was left as
// it is (`issue`). Both are commands, logged and taken back as any other (docs/states.md §3).
import type { DatabaseSync } from "node:sqlite"

import { z } from "zod"

import { KeepIssue } from "../shared/protocol.ts"
import { RequestError } from "./book.ts"
import { type Command, type Row, getSegment, sent } from "./command-kit.ts"

/** As logged: done again, or put back by taking back its opening again — the row as it was left. */
const Kept = z.strictObject({
  id: z.int(), kind: z.enum(["note", "check"]), segmentId: z.int().nullable(), ref: z.string(), version: z.int().nullable(),
  closedAt: z.string(), createdAt: z.string(),
})
type Kept = z.infer<typeof Kept>
const IssueId = z.strictObject({ id: z.int() })
/** `seenAt` only as logged: done again, it was looked at when it first was. */
const See = z.strictObject({ segmentId: z.int(), seenAt: z.string().optional() })
const SourceOf = z.strictObject({ segmentId: z.int() })

/** The time now, as the book keeps times (UTC). */
const timeNow = (db: DatabaseSync) => String(db.prepare("SELECT datetime('now') now").get()?.now)
/** A number no row has or had, as far as the log goes: one taken away is brought back under its own. */
const nextId = (db: DatabaseSync) =>
  1 + Number(db.prepare("SELECT max(id) id FROM (SELECT max(id) id FROM issue UNION ALL SELECT max(json_extract(params, '$.id')) FROM ops WHERE name IN ('keepIssue', 'unkeepIssue'))").get()?.id ?? 0)
/** The last row of the thing, which says where it is: a note's wherever it is, a check's of its paragraph. */
const lastOf = (db: DatabaseSync, p: KeepIssue): Row | undefined =>
  p.kind === "note"
    ? db.prepare("SELECT * FROM issue WHERE kind = 'note' AND ref = ? ORDER BY id DESC LIMIT 1").get(p.ref)
    : db.prepare("SELECT * FROM issue WHERE kind = 'check' AND segment_id = ? AND ref = ? ORDER BY id DESC LIMIT 1").get(p.segmentId, p.ref)
const getIssue = (db: DatabaseSync, id: number): Row => {
  const row = db.prepare("SELECT * FROM issue WHERE id = ?").get(id)
  if (!row) throw new RequestError(404, `issue ${id} not found`)
  return row
}
const logged = (row: Row): Kept => Kept.parse({
  id: row.id, kind: row.kind, segmentId: row.segment_id, ref: row.ref, version: row.version, closedAt: row.closed_at, createdAt: row.created_at,
})
const getSource = (db: DatabaseSync, segmentId: number): Row | undefined => {
  getSegment(db, segmentId)
  return db.prepare("SELECT seen_at FROM source_before WHERE segment_id = ?").get(segmentId)
}

/** What the translator sent, as it is left: refused where it is no longer as it was read, or is left so already. */
function toKeep(db: DatabaseSync, p: KeepIssue): Kept {
  if (p.kind === "note") {
    const id = Number(p.ref.slice("note:".length))
    const note = db.prepare("SELECT kind, anchored, segment_id FROM note WHERE id = ?").get(id)
    if (!note) throw new RequestError(404, `note ${id} not found`)
    if (note.kind !== "author") throw new RequestError(400, `keepIssue: note ${id} is the translator's; only an author's note with no place comes into Triage`)
    if (note.anchored === 1) throw new RequestError(409, `note ${id} was tied to ¶${String(note.segment_id)} since it was read`)
  } else if (getSegment(db, p.segmentId).version !== p.version) throw new RequestError(409, `paragraph ${p.segmentId} changed since it was read`)
  const last = lastOf(db, p)
  const version = p.kind === "check" ? p.version : null
  if (last?.state === "canceled" && last.version === version) throw new RequestError(400, `keepIssue: ${p.ref} is left as it is already; open it again first`)
  const now = timeNow(db)
  // one opened again is left again; one left at another version of its paragraph stays as it was, and this is another
  const [id, createdAt] = last?.state === "open" ? [Number(last.id), String(last.created_at)] : [nextId(db), now]
  return { id, kind: p.kind, segmentId: p.kind === "check" ? p.segmentId : null, ref: p.ref, version, closedAt: now, createdAt }
}

export const TRIAGE: Record<string, Command> = {
  /** Leave something that came into Triage as it is. As logged, the row as it was left, under its own number. */
  keepIssue(db, params) {
    const kept = typeof params === "object" && params !== null && "id" in params ? sent(Kept, "keepIssue", params) : toKeep(db, sent(KeepIssue, "keepIssue", params))
    const was = db.prepare("SELECT state FROM issue WHERE id = ?").get(kept.id)
    if (was?.state === "canceled") throw new RequestError(400, `keepIssue: issue ${kept.id} is left as it is already; open it again first`)
    if (was) db.prepare("UPDATE issue SET state = 'canceled', resolution = 'kept', closed_at = ?, version = ? WHERE id = ?").run(kept.closedAt, kept.version, kept.id)
    else
      db.prepare("INSERT INTO issue(id, kind, segment_id, ref, version, state, resolution, closed_at, created_at) VALUES (?, ?, ?, ?, ?, 'canceled', 'kept', ?, ?)")
        .run(kept.id, kept.kind, kept.segmentId, kept.ref, kept.version, kept.closedAt, kept.createdAt)
    return {
      result: null,
      forward: kept,
      inverse: was ? { name: "reopenIssue", params: { id: kept.id } } : { name: "unkeepIssue", params: { id: kept.id } },
      segmentIds: kept.segmentId === null ? [] : [kept.segmentId],
    }
  },

  /** The way back from leaving something as it is the first time, and only that: one opened again is open, never taken away. */
  unkeepIssue(db, params) {
    const cur = getIssue(db, sent(IssueId, "unkeepIssue", params).id)
    db.prepare("DELETE FROM issue WHERE id = ?").run(Number(cur.id))
    return { result: null, forward: { id: Number(cur.id) }, inverse: { name: "keepIssue", params: logged(cur) }, segmentIds: cur.segment_id === null ? [] : [Number(cur.segment_id)] }
  },

  /** Open again something left as it is: it is in Triage again, as long as what it is of is there. */
  reopenIssue(db, params) {
    const cur = getIssue(db, sent(IssueId, "reopenIssue", params).id)
    if (cur.state === "open") throw new RequestError(400, `reopenIssue: issue ${String(cur.id)} is open`)
    db.prepare("UPDATE issue SET state = 'open', resolution = NULL, closed_at = NULL, version = NULL WHERE id = ?").run(Number(cur.id))
    return { result: null, forward: { id: Number(cur.id) }, inverse: { name: "keepIssue", params: logged(cur) }, segmentIds: cur.segment_id === null ? [] : [Number(cur.segment_id)] }
  },

  /** The translator has looked at how a paragraph's source changed under its translation. Said again, or of a paragraph
   *  with nothing to look at, it changes nothing: the first look is the one kept. */
  seeSourceChange(db, params) {
    const p = sent(See, "seeSourceChange", params)
    const cur = getSource(db, p.segmentId)
    if (!cur || cur.seen_at !== null) return { result: null, unchanged: true }
    const seenAt = p.seenAt ?? timeNow(db)
    db.prepare("UPDATE source_before SET seen_at = ? WHERE segment_id = ?").run(seenAt, p.segmentId)
    return { result: null, forward: { segmentId: p.segmentId, seenAt }, inverse: { name: "reopenSourceChange", params: { segmentId: p.segmentId } }, segmentIds: [p.segmentId] }
  },

  /** A source change looked at is to be looked at again. */
  reopenSourceChange(db, params) {
    const p = sent(SourceOf, "reopenSourceChange", params)
    const cur = getSource(db, p.segmentId)
    if (!cur) throw new RequestError(404, `¶${p.segmentId}'s source did not change under it`)
    if (cur.seen_at === null) throw new RequestError(400, `reopenSourceChange: ¶${p.segmentId}'s source change is not looked at yet`)
    db.prepare("UPDATE source_before SET seen_at = NULL WHERE segment_id = ?").run(p.segmentId)
    return { result: null, forward: p, inverse: { name: "seeSourceChange", params: { segmentId: p.segmentId, seenAt: String(cur.seen_at) } }, segmentIds: [p.segmentId] }
  },
}
