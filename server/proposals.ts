// Proposals (docs/proposals.md §4): what anyone but the translator writes — Claude, and later the editor — is not the
// book's until the translator takes it. A proposal is a whole text: a paragraph's translation, or a note's. Taken as it
// is or edited, it is written as the translator's change by the command that writes such a text, run as a step of the
// taking — one change, one ⌘Z — and the proposal says where the text came from. Turned down, it is kept. Never deleted,
// but by taking back its making (docs/states.md §4).
import type { DatabaseSync } from "node:sqlite"
import { isDeepStrictEqual } from "node:util"

import { z } from "zod"

import { docText } from "../shared/doc.ts"
import { mergeDocs, mergeTexts } from "../shared/merge-text.ts"
import { Doc, PROPOSAL_ORIGINS } from "../shared/protocol.ts"
import { RequestError } from "./book.ts"
import { type Command, type Done, type Row, getSegment, sent } from "./command-kit.ts"
import { NOTES } from "./notes.ts"
import { SEGMENTS } from "./segments.ts"

const Origin = z.enum(PROPOSAL_ORIGINS)
/** The words a proposal of some words changes, to show them; none for a whole text. */
const Quote = z.string().min(1).nullable().optional()
/** Why, in a line; none said is none. */
const Why = z.string().trim().max(10_000).nullable().optional()
const NewProposal = z.discriminatedUnion("target", [
  /** A paragraph's translation, over the version of the paragraph the proposer read. */
  z.strictObject({ target: z.literal("translation"), segmentId: z.int(), expectVersion: z.int(), after: Doc, quote: Quote, why: Why, origin: Origin }),
  /** A note's text, over the text the proposer read (null: none yet). A note has no version. */
  z.strictObject({ target: z.literal("note"), noteId: z.int(), was: z.string().nullable(), after: z.string().trim().min(1).max(10_000), quote: Quote, why: Why, origin: Origin }),
])
/** As logged: made again, or brought back by taking back its taking away — the row as it was made, under its own number. */
const Made = z.strictObject({
  id: z.int(), target: z.enum(["translation", "note"]), segmentId: z.int().nullable(), noteId: z.int().nullable(), baseVersion: z.int().nullable(),
  before: z.string().nullable(), after: z.string(), quote: z.string().nullable(), why: z.string().nullable(), origin: Origin, createdAt: z.string(),
})
type Made = z.infer<typeof Made>
/** The write a taking makes, as logged: the command and what it was given, run again as it is. */
const Step = z.strictObject({ name: z.enum(["updateSegment", "setNote"]), params: z.unknown(), segmentIds: z.array(z.int()) })
/** Taken as it is, or edited — over what the translator read: a translation's paragraph at its version, a note's text. */
const Accept = z.strictObject({ id: z.int(), edited: z.union([Doc, z.string()]).optional(), expectVersion: z.int().optional(), was: z.string().nullable().optional() })
/** As logged: done again with the write it made, at the time it first was. */
const Accepted = z.strictObject({ id: z.int(), resolution: z.enum(["accepted", "edited"]), closedAt: z.string(), step: Step })
const Unaccept = z.strictObject({ id: z.int(), step: Step })
/** `closedAt` only as logged: done again, it is closed when it first was. */
const Reject = z.strictObject({ id: z.int(), closedAt: z.string().optional() })
const ProposalId = z.strictObject({ id: z.int() })

/** The time now, as the book keeps times (UTC). */
const timeNow = (db: DatabaseSync) => String(db.prepare("SELECT datetime('now') now").get()?.now)
/** A number no proposal has or had, as far as the log goes: one taken away is brought back under its own. */
const nextId = (db: DatabaseSync) =>
  1 + Number(db.prepare("SELECT max(id) id FROM (SELECT max(id) id FROM proposal UNION ALL SELECT max(json_extract(params, '$.id')) FROM ops WHERE name IN ('propose', 'unpropose'))").get()?.id ?? 0)
const getProposal = (db: DatabaseSync, id: number): Row => {
  const row = db.prepare("SELECT * FROM proposal WHERE id = ?").get(id)
  if (!row) throw new RequestError(404, `proposal ${id} not found`)
  return row
}
const getNote = (db: DatabaseSync, id: number): Row => {
  const row = db.prepare("SELECT * FROM note WHERE id = ?").get(id)
  if (!row) throw new RequestError(404, `note ${id} not found`)
  return row
}
const made = (row: Row): Made => Made.parse({
  id: row.id, target: row.target, segmentId: row.segment_id, noteId: row.note_id, baseVersion: row.base_version,
  before: row.before, after: row.after, quote: row.quote, why: row.why, origin: row.origin, createdAt: row.created_at,
})
/** The paragraphs a proposal is of: a translation's, or the one its note is at now. */
const paragraphsOf = (db: DatabaseSync, row: { segment_id?: unknown; note_id?: unknown }): number[] => {
  if (row.segment_id != null) return [Number(row.segment_id)]
  const note = db.prepare("SELECT segment_id FROM note WHERE id = ?").get(Number(row.note_id))
  return note ? [Number(note.segment_id)] : []
}
const isOpen = (cur: Row, name: string) => {
  if (cur.state === "done") throw new RequestError(400, `${name}: proposal ${String(cur.id)} was taken into the book; take that back instead`)
  if (cur.state === "canceled") throw new RequestError(400, `${name}: proposal ${String(cur.id)} was turned down; open it again first`)
}
/** Run a write as a step of a taking, or of taking one back: what it did, or a 400 where it would change nothing. */
const write = (db: DatabaseSync, step: { name: "updateSegment" | "setNote"; params: unknown }, what: string): Exclude<Done, { unchanged: true }> => {
  const done = (step.name === "updateSegment" ? SEGMENTS.updateSegment! : NOTES.setNote!)(db, step.params)
  if ("unchanged" in done) throw new RequestError(400, `${what} has this text already: turn the proposal down instead`)
  return done
}
/** Close a taken proposal, with the version a translation made. */
const close = (db: DatabaseSync, cur: Row, resolution: "accepted" | "edited", closedAt: string) => {
  const version = cur.target === "translation" ? Number(getSegment(db, Number(cur.segment_id)).version) : null
  db.prepare("UPDATE proposal SET state = 'done', resolution = ?, closed_at = ?, result_version = ? WHERE id = ?").run(resolution, closedAt, version, Number(cur.id))
}

export const PROPOSALS: Record<string, Command> = {
  /** Propose a whole text for a paragraph's translation or a note: refused where what was read is no longer there, or
   *  where it is the text there is. As logged, the row as it was made. */
  propose(db, params) {
    let row: Made
    if (typeof params === "object" && params !== null && "id" in params) row = sent(Made, "propose", params)
    else {
      const p = sent(NewProposal, "propose", params)
      const [quote, why, createdAt] = [p.quote ?? null, p.why || null, timeNow(db)]
      if (p.target === "translation") {
        const cur = getSegment(db, p.segmentId)
        if (cur.version !== p.expectVersion) throw new RequestError(409, `paragraph ${p.segmentId} changed since it was read`)
        if (!docText(p.after).trim()) throw new RequestError(400, "propose: a translation cannot be empty")
        if (docText(p.after) === String(cur.target_text ?? "")) throw new RequestError(400, `propose: ¶${p.segmentId}'s translation is already this text`)
        row = { id: nextId(db), target: "translation", segmentId: p.segmentId, noteId: null, baseVersion: p.expectVersion, before: cur.target_doc === null ? null : String(cur.target_doc), after: JSON.stringify(p.after), quote, why, origin: p.origin, createdAt }
      } else {
        const cur = getNote(db, p.noteId)
        const body = cur.body_target === null ? null : String(cur.body_target)
        if (body !== p.was) throw new RequestError(409, `note ${p.noteId} changed since it was read`)
        if (body === p.after) throw new RequestError(400, `propose: note ${p.noteId} is already this text`)
        row = { id: nextId(db), target: "note", segmentId: null, noteId: p.noteId, baseVersion: null, before: body, after: p.after, quote, why, origin: p.origin, createdAt }
      }
    }
    db.prepare("INSERT INTO proposal(id, target, segment_id, note_id, base_version, before, after, quote, why, origin, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(row.id, row.target, row.segmentId, row.noteId, row.baseVersion, row.before, row.after, row.quote, row.why, row.origin, row.createdAt)
    return { result: { id: row.id }, forward: row, inverse: { name: "unpropose", params: { id: row.id } }, segmentIds: paragraphsOf(db, { segment_id: row.segmentId, note_id: row.noteId }) }
  },

  /** The way back from proposing, and only that: a proposal turned down is rejected, never taken away. */
  unpropose(db, params) {
    const cur = getProposal(db, sent(ProposalId, "unpropose", params).id)
    const segmentIds = paragraphsOf(db, cur)
    db.prepare("DELETE FROM proposal WHERE id = ?").run(Number(cur.id))
    return { result: null, forward: { id: Number(cur.id) }, inverse: { name: "propose", params: made(cur) }, segmentIds }
  },

  /** Take an open proposal into the book, as it is or edited: written as the translator's change — a translation as a
   *  draft, as Claude's writes are, for confirming a paragraph is the translator's apart — in this same change. Laid on
   *  the text there now where that changed since it was proposed (shared/merge-text.ts): refused where the two changed
   *  the same words, unless edited. An edit is made over what the translator read, and refused where that is no longer
   *  there. As logged, with the write it made. */
  acceptProposal(db, params) {
    let taken: z.infer<typeof Accepted>
    const step = (name: "updateSegment" | "setNote", done: Exclude<Done, { unchanged: true }>) => ({ name, params: done.forward, segmentIds: done.segmentIds })
    let done: Exclude<Done, { unchanged: true }>
    let cur: Row
    if (typeof params === "object" && params !== null && "step" in params) {
      taken = sent(Accepted, "acceptProposal", params)
      cur = getProposal(db, taken.id)
      isOpen(cur, "acceptProposal")
      done = write(db, { name: taken.step.name, params: taken.step.params }, `proposal ${taken.id}'s text`)
    } else {
      const p = sent(Accept, "acceptProposal", params)
      cur = getProposal(db, p.id)
      isOpen(cur, "acceptProposal")
      if (p.edited !== undefined && !(typeof p.edited === "string" ? p.edited : docText(p.edited)).trim()) throw new RequestError(400, "acceptProposal: an edit cannot be empty; turn the proposal down instead")
      const conflict = (what: string) => new RequestError(409, `${what} changed since it was proposed, in the words it changes: edit it in, or turn it down`)
      if (cur.target === "translation") {
        if (typeof p.edited === "string") throw new RequestError(400, "acceptProposal: a translation is edited as a document")
        if (p.was !== undefined) throw new RequestError(400, "acceptProposal: a translation is read at its paragraph's version (expectVersion)")
        const segment = getSegment(db, Number(cur.segment_id))
        if (p.expectVersion !== undefined && segment.version !== p.expectVersion) throw new RequestError(409, `paragraph ${String(cur.segment_id)} changed since it was read`)
        if (p.edited !== undefined && p.expectVersion === undefined) throw new RequestError(400, "acceptProposal: an edit says the version of the paragraph it was made over (expectVersion)")
        // the translation, not the version: a paragraph's version moves with its status, its source, a step taken back
        // and done again, where the text proposed over stands as it was
        const docOf = (stored: unknown): Doc | null => (stored === null ? null : Doc.parse(JSON.parse(String(stored))))
        const after = Doc.parse(JSON.parse(String(cur.after)))
        const merged = mergeDocs(docOf(cur.before), after, docOf(segment.target_doc))
        if (merged.kind === "conflict" && p.edited === undefined) throw conflict(`¶${String(cur.segment_id)}'s translation`)
        const proposed = merged.kind === "merged" ? merged.value : merged.kind === "clean" ? after : null
        const text = p.edited ?? proposed!
        done = write(db, { name: "updateSegment", params: { id: Number(cur.segment_id), targetDoc: text, status: "draft" } }, `¶${String(cur.segment_id)}`)
        taken = { id: p.id, resolution: proposed !== null && isDeepStrictEqual(text, proposed) ? "accepted" : "edited", closedAt: timeNow(db), step: step("updateSegment", done) }
      } else {
        if (p.edited !== undefined && typeof p.edited !== "string") throw new RequestError(400, "acceptProposal: a note is edited as its text")
        if (p.expectVersion !== undefined) throw new RequestError(400, "acceptProposal: a note has no version: it is read by its text (was)")
        const note = getNote(db, Number(cur.note_id))
        const body = note.body_target === null ? null : String(note.body_target)
        if (p.was !== undefined && p.was !== body) throw new RequestError(409, `note ${String(cur.note_id)} changed since it was read`)
        if (p.edited !== undefined && p.was === undefined) throw new RequestError(400, "acceptProposal: an edit says the note's text it was made over (was)")
        const merged = mergeTexts(cur.before === null ? null : String(cur.before), String(cur.after), body)
        if (merged.kind === "conflict" && p.edited === undefined) throw conflict(`note ${String(cur.note_id)}`)
        const proposed = merged.kind === "merged" ? merged.value : merged.kind === "clean" ? String(cur.after) : null
        const text = (p.edited as string | undefined)?.trim() ?? proposed!
        done = write(db, { name: "setNote", params: { id: Number(cur.note_id), body: text, was: { body } } }, `note ${String(cur.note_id)}`)
        taken = { id: p.id, resolution: text === proposed ? "accepted" : "edited", closedAt: timeNow(db), step: step("setNote", done) }
      }
    }
    close(db, cur, taken.resolution, taken.closedAt)
    return {
      result: null,
      forward: taken,
      inverse: { name: "unacceptProposal", params: { id: taken.id, step: { name: done.inverse.name, params: done.inverse.params, segmentIds: done.segmentIds } } },
      segmentIds: done.segmentIds,
    }
  },

  /** The way back from taking a proposal, and only that: the text as it was, the proposal open again. */
  unacceptProposal(db, params) {
    const p = sent(Unaccept, "unacceptProposal", params)
    const cur = getProposal(db, p.id)
    const done = write(db, p.step as { name: "updateSegment" | "setNote"; params: unknown }, `proposal ${p.id}'s paragraph`)
    db.prepare("UPDATE proposal SET state = 'open', resolution = NULL, closed_at = NULL, result_version = NULL WHERE id = ?").run(p.id)
    return {
      result: null,
      forward: p,
      inverse: { name: "acceptProposal", params: { id: p.id, resolution: cur.resolution, closedAt: cur.closed_at, step: { name: done.inverse.name, params: done.inverse.params, segmentIds: done.segmentIds } } },
      segmentIds: done.segmentIds,
    }
  },

  /** Turn an open proposal down. It is kept. */
  rejectProposal(db, params) {
    const p = sent(Reject, "rejectProposal", params)
    const cur = getProposal(db, p.id)
    isOpen(cur, "rejectProposal")
    const closedAt = p.closedAt ?? timeNow(db)
    db.prepare("UPDATE proposal SET state = 'canceled', resolution = 'rejected', closed_at = ? WHERE id = ?").run(closedAt, p.id)
    return { result: null, forward: { id: p.id, closedAt }, inverse: { name: "reopenProposal", params: { id: p.id } }, segmentIds: paragraphsOf(db, cur) }
  },

  /** Open again a proposal turned down. One taken is in the book: that is taken back, not opened again. */
  reopenProposal(db, params) {
    const cur = getProposal(db, sent(ProposalId, "reopenProposal", params).id)
    if (cur.state === "open") throw new RequestError(400, `reopenProposal: proposal ${String(cur.id)} is open`)
    if (cur.state === "done") throw new RequestError(400, `reopenProposal: proposal ${String(cur.id)} was taken into the book; take that back instead`)
    db.prepare("UPDATE proposal SET state = 'open', resolution = NULL, closed_at = NULL WHERE id = ?").run(Number(cur.id))
    return { result: null, forward: { id: Number(cur.id) }, inverse: { name: "rejectProposal", params: { id: Number(cur.id), closedAt: String(cur.closed_at) } }, segmentIds: paragraphsOf(db, cur) }
  },
}
