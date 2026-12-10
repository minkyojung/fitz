// The commands on translation memos (docs/understanding.md §2.2): what the translator notes of some words of the source
// or the translation — how it is read, whether it is so, how it is put — for the editor or for themselves. Kept in the
// prototype's `comment` table (migrate.ts, version 5), whose anchor columns, named for the source, hold the anchor into
// whichever side the memo is on. A memo's place is the words themselves (docs/data-contract.md §4), and changing a memo
// changes no paragraph.
import type { DatabaseSync } from "node:sqlite"

import { z } from "zod"

import type { Anchor } from "../shared/anchor.ts"
import { MemoKind } from "../shared/protocol.ts"
import { RequestError } from "./book.ts"
import { type Command, type Row, getSegment, sent } from "./command-kit.ts"
import { Place, StoredAnchor, anchorIn } from "./notes.ts"

const Side = z.enum(["source", "target"])
const Body = z.string().trim().min(1).max(10_000)
const NewMemo = z.strictObject({ segmentId: z.int(), side: Side, at: Place, body: Body, kind: MemoKind, external: z.boolean() })
/** As logged: done again, or a memo brought back — as it was, its kind none if it had none. */
const LoggedMemo = z.strictObject({ id: z.int(), segmentId: z.int(), side: Side, anchor: StoredAnchor.nullable(), body: z.string(), kind: MemoKind.nullable(), external: z.boolean(), done: z.boolean(), author: z.enum(["translator", "agent"]), createdAt: z.string() })
const SetMemo = z.strictObject({
  id: z.int(),
  body: Body.optional(),
  /** null only as logged: back to one that had no kind. */
  kind: MemoKind.nullable().optional(),
  done: z.boolean().optional(),
  external: z.boolean().optional(),
  /** What the writer last saw of its words. Not part of the logged command. */
  was: z.string().optional(),
})
const DeleteMemo = z.strictObject({ id: z.int(), was: z.string().optional() })

const getMemo = (db: DatabaseSync, id: number): Row => {
  const row = db.prepare("SELECT * FROM comment WHERE id = ?").get(id)
  if (!row) throw new RequestError(404, `memo ${id} not found`)
  return row
}
const anchorOf = (row: Row): Anchor | null =>
  row.src_exact === null ? null : { exact: String(row.src_exact), prefix: String(row.src_prefix ?? ""), suffix: String(row.src_suffix ?? ""), start: Number(row.src_start), end: Number(row.src_end) }
const columns = (anchor: Anchor | null) => (anchor ? [anchor.exact, anchor.prefix, anchor.suffix, anchor.start, anchor.end] : [null, null, null, null, null])
const changed = (id: number) => new RequestError(409, `memo ${id} changed since it was read`)

/** A number no memo has or had, as far as the log goes: one taken away is brought back under its own. */
const nextId = (db: DatabaseSync) =>
  1 + Number(db.prepare("SELECT max(id) id FROM (SELECT max(id) id FROM comment UNION ALL SELECT max(json_extract(params, '$.id')) FROM ops WHERE name IN ('addMemo', 'deleteMemo'))").get()?.id ?? 0)

export const MEMOS: Record<string, Command> = {
  addMemo(db, params) {
    const logged = typeof params === "object" && params !== null && "id" in params
    const p = logged ? sent(LoggedMemo, "addMemo", params) : sent(NewMemo, "addMemo", params)
    getSegment(db, p.segmentId)
    const memo = "id" in p ? p : { ...p, id: nextId(db), anchor: anchorIn(db, p.segmentId, p.side, p.at, "a memo"), done: false, author: "translator" as const, createdAt: String(db.prepare("SELECT datetime('now') now").get()?.now) }
    db.prepare("INSERT INTO comment(id, segment_id, side, src_exact, src_prefix, src_suffix, src_start, src_end, body, kind, external, resolved, author, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(memo.id, memo.segmentId, memo.side, ...columns(memo.anchor), memo.body, memo.kind, memo.external ? 1 : 0, memo.done ? 1 : 0, memo.author, memo.createdAt)
    const { id, segmentId, side, anchor, body, kind, external, done, author, createdAt } = memo
    return { result: { id }, forward: { id, segmentId, side, anchor, body, kind, external, done, author, createdAt }, inverse: { name: "deleteMemo", params: { id } }, segmentIds: [segmentId] }
  },

  setMemo(db, params) {
    const p = sent(SetMemo, "setMemo", params)
    if (p.body === undefined && p.kind === undefined && p.done === undefined && p.external === undefined) throw new RequestError(400, "setMemo: nothing to set")
    const cur = getMemo(db, p.id)
    const was = { body: String(cur.body), kind: cur.kind === null ? null : (String(cur.kind) as MemoKind), done: cur.resolved === 1, external: cur.external === 1 }
    if (p.body !== undefined && p.was !== undefined && p.was !== was.body) throw changed(p.id)
    const now = { body: p.body ?? was.body, kind: p.kind === undefined ? was.kind : p.kind, done: p.done ?? was.done, external: p.external ?? was.external }
    const result = { id: p.id }
    if (now.body === was.body && now.kind === was.kind && now.done === was.done && now.external === was.external) return { result, unchanged: true }
    db.prepare("UPDATE comment SET body = ?, kind = ?, resolved = ?, external = ? WHERE id = ?").run(now.body, now.kind, now.done ? 1 : 0, now.external ? 1 : 0, p.id)
    return { result, forward: { id: p.id, ...now }, inverse: { name: "setMemo", params: { id: p.id, ...was } }, segmentIds: [Number(cur.segment_id)] }
  },

  deleteMemo(db, params) {
    const p = sent(DeleteMemo, "deleteMemo", params)
    const cur = getMemo(db, p.id)
    if (p.was !== undefined && p.was !== String(cur.body)) throw changed(p.id)
    db.prepare("DELETE FROM comment WHERE id = ?").run(p.id)
    const segmentId = Number(cur.segment_id)
    return {
      result: null,
      forward: { id: p.id },
      inverse: {
        name: "addMemo",
        params: { id: p.id, segmentId, side: String(cur.side), anchor: anchorOf(cur), body: String(cur.body), kind: cur.kind, external: cur.external === 1, done: cur.resolved === 1, author: String(cur.author), createdAt: String(cur.created_at) },
      },
      segmentIds: [segmentId],
    }
  },
}
