// The commands on notes: a translator's note added and taken away. Names and log shapes are the prototype's. A note's place is the words themselves
// (a text anchor, docs/data-contract.md §4): the paragraph may change under it, and changing a note changes no paragraph.
import type { DatabaseSync } from "node:sqlite"

import { z } from "zod"

import { makeAnchor, type Anchor } from "../shared/anchor.ts"
import { RequestError } from "./book.ts"
import { type Command, type Row, checkVersion, getSegment, sent } from "./command-kit.ts"

const StoredAnchor = z.strictObject({ exact: z.string(), prefix: z.string(), suffix: z.string(), start: z.int(), end: z.int() })
/** Some words of a paragraph's translation, as the writer sees it: offsets into its text at that version. The anchor is
 *  made here, so that none is stored that was not words of the translation. */
const Place = z.strictObject({ start: z.int(), end: z.int(), expectVersion: z.int() })
const Body = z.string().trim().max(10_000)

const NewNote = z.strictObject({ segmentId: z.int(), at: Place, body: Body.min(1) })
/** As logged: done again, or a note brought back. */
const LoggedNote = z.strictObject({ id: z.int(), segmentId: z.int(), anchor: StoredAnchor.nullable(), body: z.string(), createdAt: z.string() })
const DeleteNote = z.strictObject({ id: z.int(), was: z.string().nullable().optional() })

const getNote = (db: DatabaseSync, id: number): Row => {
  const row = db.prepare("SELECT * FROM note WHERE id = ?").get(id)
  if (!row) throw new RequestError(404, `note ${id} not found`)
  return row
}
const bodyOf = (row: Row) => (row.body_target === null ? null : String(row.body_target))
const anchorOf = (row: Row): Anchor | null =>
  row.tgt_exact === null ? null : { exact: String(row.tgt_exact), prefix: String(row.tgt_prefix ?? ""), suffix: String(row.tgt_suffix ?? ""), start: Number(row.tgt_start), end: Number(row.tgt_end) }
const columns = (anchor: Anchor | null) => (anchor ? [anchor.exact, anchor.prefix, anchor.suffix, anchor.start, anchor.end] : [null, null, null, null, null])
const changed = (id: number) => new RequestError(409, `note ${id} changed since it was read`)

/** The anchor of some words of a paragraph's translation. */
function anchorAt(db: DatabaseSync, segmentId: number, place: z.infer<typeof Place>): Anchor {
  const segment = getSegment(db, segmentId)
  checkVersion(segment, place.expectVersion)
  const text = segment.target_text === null ? "" : String(segment.target_text)
  if (!text.trim()) throw new RequestError(400, `¶${segmentId} has no translation to place a note in`)
  const { start, end } = place
  const words = start >= 0 && start < end && end <= text.length ? text.slice(start, end) : ""
  if (!words.trim()) throw new RequestError(400, "a note is placed at some words of the translation")
  if (words.trim().includes("\n")) throw new RequestError(400, "a note is placed at words within one block of the translation")
  // the blanks at the ends of what was chosen are not part of the words
  const from = start + (words.length - words.trimStart().length)
  return makeAnchor(text, from, from + words.trim().length)
}

/** A number no note has or had, as far as the log goes: one that was taken away can be brought back under its own,
 *  whoever has added one since. */
const nextId = (db: DatabaseSync) =>
  1 + Number(db.prepare("SELECT max(id) id FROM (SELECT max(id) id FROM note UNION ALL SELECT max(json_extract(params, '$.id')) FROM ops WHERE name IN ('addNote', 'deleteNote'))").get()?.id ?? 0)

export const NOTES: Record<string, Command> = {
  addNote(db, params) {
    const logged = typeof params === "object" && params !== null && "id" in params
    const p = logged ? sent(LoggedNote, "addNote", params) : sent(NewNote, "addNote", params)
    getSegment(db, p.segmentId)
    const { id, anchor, createdAt } = "id" in p ? p : { id: nextId(db), anchor: anchorAt(db, p.segmentId, p.at), createdAt: String(db.prepare("SELECT datetime('now') now").get()?.now) }
    db.prepare("INSERT INTO note(id, segment_id, kind, tgt_exact, tgt_prefix, tgt_suffix, tgt_start, tgt_end, body_target, anchored, created_at) VALUES (?, ?, 'translator', ?, ?, ?, ?, ?, ?, 1, ?)")
      .run(id, p.segmentId, ...columns(anchor), p.body, createdAt)
    return { result: { id }, forward: { id, segmentId: p.segmentId, anchor, body: p.body, createdAt }, inverse: { name: "deleteNote", params: { id } }, segmentIds: [p.segmentId] }
  },

  deleteNote(db, params) {
    const p = sent(DeleteNote, "deleteNote", params)
    const cur = getNote(db, p.id)
    if (cur.kind !== "translator") throw new RequestError(400, "an author's note is the book's: it cannot be taken away")
    if (p.was !== undefined && p.was !== bodyOf(cur)) throw changed(p.id)
    db.prepare("DELETE FROM note WHERE id = ?").run(p.id)
    const segmentId = Number(cur.segment_id)
    return {
      result: null,
      forward: { id: p.id },
      inverse: { name: "addNote", params: { id: p.id, segmentId, anchor: anchorOf(cur), body: String(cur.body_target), createdAt: String(cur.created_at) } },
      segmentIds: [segmentId],
    }
  },
}
