// Proposals (docs/proposals.md §4): what anyone but the translator writes — Claude, and later the editor — is not the
// book's until the translator takes it. A proposal is one thing written whole: a paragraph's translation, a note's text,
// a new note at some words of a translation, a glossary term's entry. Taken as it is or edited, it is written as the
// translator's change by the command that writes such a thing, run as a step of the taking — one change, one ⌘Z — and
// the proposal says where it came from. Turned down, it is kept. Never deleted, but by taking back its making
// (docs/states.md §4).
import type { DatabaseSync } from "node:sqlite"
import { isDeepStrictEqual } from "node:util"

import { z } from "zod"

import { docText } from "../shared/doc.ts"
import { mergeDocs, mergeTexts } from "../shared/merge-text.ts"
import { Doc, PROPOSAL_ORIGINS, TermEntry } from "../shared/protocol.ts"
import { RequestError } from "./book.ts"
import { type Command, type Done, type Row, getSegment, sent } from "./command-kit.ts"
import { GLOSSARY, entryOf, tidy } from "./glossary.ts"
import { NOTES } from "./notes.ts"
import { SEGMENTS } from "./segments.ts"

const Origin = z.enum(PROPOSAL_ORIGINS)
/** The words a proposal of some words changes, to show them; none for a whole text. */
const Quote = z.string().min(1).nullable().optional()
/** Why, in a line; none said is none. */
const Why = z.string().trim().max(10_000).nullable().optional()
/** A note's text, as a note command takes it. */
const NoteText = z.string().trim().min(1).max(10_000)
const NewProposal = z.discriminatedUnion("target", [
  /** A paragraph's translation, over the version of the paragraph the proposer read. */
  z.strictObject({ target: z.literal("translation"), segmentId: z.int(), expectVersion: z.int(), after: Doc, quote: Quote, why: Why, origin: Origin }),
  /** A note's text, over the text the proposer read (null: none yet). A note has no version. */
  z.strictObject({ target: z.literal("note"), noteId: z.int(), was: z.string().nullable(), after: NoteText, quote: Quote, why: Why, origin: Origin }),
  /** A translator's note at some words of a paragraph's translation, found once in it at the version the proposer read. */
  z.strictObject({ target: z.literal("new_note"), segmentId: z.int(), expectVersion: z.int(), quote: z.string().min(1).max(500), after: NoteText, why: Why, origin: Origin }),
  /** A glossary term's entry, over the entry the proposer read (null: not in the glossary yet). */
  z.strictObject({ target: z.literal("term"), term: z.string().trim().min(1).max(200), was: TermEntry.nullable(), after: TermEntry, why: Why, origin: Origin }),
])
const TARGETS = ["translation", "note", "new_note", "term"] as const
/** As logged: made again, or brought back by taking back its taking away — the row as it was made, under its own number. */
const Made = z.strictObject({
  id: z.int(), target: z.enum(TARGETS), segmentId: z.int().nullable(), noteId: z.int().nullable(), term: z.string().nullable(), baseVersion: z.int().nullable(),
  before: z.string().nullable(), after: z.string(), quote: z.string().nullable(), why: z.string().nullable(), origin: Origin, createdAt: z.string(),
})
type Made = z.infer<typeof Made>
/** The commands a taking runs, or its taking back: each writes what one target is. */
const WRITERS = {
  updateSegment: SEGMENTS.updateSegment!,
  setNote: NOTES.setNote!,
  addNote: NOTES.addNote!,
  deleteNote: NOTES.deleteNote!,
  setGlossaryTerm: GLOSSARY.setGlossaryTerm!,
  removeGlossaryWord: GLOSSARY.removeGlossaryWord!,
}
type Writing = keyof typeof WRITERS
/** The write a taking makes, as logged: the command and what it was given, run again as it is. */
const Step = z.strictObject({ name: z.enum(Object.keys(WRITERS) as [Writing, ...Writing[]]), params: z.unknown(), segmentIds: z.array(z.int()) })
/** Taken as it is, or edited — over what the translator read: a paragraph at its version (a translation, a new note), a
 *  note's text, a term's entry. */
const Accept = z.strictObject({ id: z.int(), edited: z.union([Doc, z.string(), TermEntry]).optional(), expectVersion: z.int().optional(), was: z.union([z.string(), TermEntry]).nullable().optional() })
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
  id: row.id, target: row.target, segmentId: row.segment_id, noteId: row.target === "new_note" ? null : row.note_id, term: row.term, baseVersion: row.base_version,
  before: row.before, after: row.after, quote: row.quote, why: row.why, origin: row.origin, createdAt: row.created_at,
})
/** The paragraphs a proposal is of: a translation's or a new note's, or the one its note is at now; a term's, none. */
const paragraphsOf = (db: DatabaseSync, row: { segment_id?: unknown; note_id?: unknown }): number[] => {
  if (row.segment_id != null) return [Number(row.segment_id)]
  if (row.note_id == null) return []
  const note = db.prepare("SELECT segment_id FROM note WHERE id = ?").get(Number(row.note_id))
  return note ? [Number(note.segment_id)] : []
}
/** The book the glossary is of: there is one. */
const bookOf = (db: DatabaseSync) => Number(db.prepare("SELECT id FROM book ORDER BY id LIMIT 1").get()?.id)
/** A term's entry as the glossary has it now; null for none. */
const termNow = (db: DatabaseSync, term: string): TermEntry | null => {
  const row = db.prepare("SELECT * FROM glossary WHERE book_id = ? AND term = ?").get(bookOf(db), term)
  return row ? TermEntry.parse(entryOf(row)) : null
}
/** An entry as it is kept: its other forms tidied, as the glossary keeps them. */
const kept = (entry: TermEntry): TermEntry => ({ ...entry, aliases: tidy(entry.aliases) })
/** Where some words are in a text: the one place they are, or none where they are not there once. */
const once = (text: string, words: string): number | null => {
  const at = text.indexOf(words)
  return at !== -1 && text.indexOf(words, at + 1) === -1 ? at : null
}
const isOpen = (cur: Row, name: string) => {
  if (cur.state === "done") throw new RequestError(400, `${name}: proposal ${String(cur.id)} was taken into the book; take that back instead`)
  if (cur.state === "canceled") throw new RequestError(400, `${name}: proposal ${String(cur.id)} was turned down; open it again first`)
}
/** Run a write as a step of a taking, or of taking one back: what it did, or a 400 where it would change nothing. */
const write = (db: DatabaseSync, step: { name: Writing; params: unknown }, what: string): Exclude<Done, { unchanged: true }> => {
  const done = WRITERS[step.name](db, step.params)
  if ("unchanged" in done) throw new RequestError(400, `${what} is so already: turn the proposal down instead`)
  return done
}
/** Close a taken proposal, with what the taking made: a translation's version, a new note's number. */
const close = (db: DatabaseSync, cur: Row, resolution: "accepted" | "edited", closedAt: string, done: Exclude<Done, { unchanged: true }>) => {
  const version = cur.target === "translation" ? Number(getSegment(db, Number(cur.segment_id)).version) : null
  const noteId = cur.target === "new_note" ? (done.result as { id: number }).id : (cur.note_id as number | null)
  db.prepare("UPDATE proposal SET state = 'done', resolution = ?, closed_at = ?, result_version = ?, note_id = ? WHERE id = ?").run(resolution, closedAt, version, noteId, Number(cur.id))
}

export const PROPOSALS: Record<string, Command> = {
  /** Propose a paragraph's translation, a note's text, a new note at some words, or a glossary term's entry: refused
   *  where what was read is no longer there, or where it is what there is. As logged, the row as it was made. */
  propose(db, params) {
    let row: Made
    if (typeof params === "object" && params !== null && "id" in params) row = sent(Made, "propose", params)
    else {
      const p = sent(NewProposal, "propose", params)
      const [quote, why, createdAt] = ["quote" in p ? (p.quote ?? null) : null, p.why || null, timeNow(db)]
      if (p.target === "translation") {
        const cur = getSegment(db, p.segmentId)
        if (cur.version !== p.expectVersion) throw new RequestError(409, `paragraph ${p.segmentId} changed since it was read`)
        if (!docText(p.after).trim()) throw new RequestError(400, "propose: a translation cannot be empty")
        if (docText(p.after) === String(cur.target_text ?? "")) throw new RequestError(400, `propose: ¶${p.segmentId}'s translation is already this text`)
        row = { id: nextId(db), target: "translation", segmentId: p.segmentId, noteId: null, term: null, baseVersion: p.expectVersion, before: cur.target_doc === null ? null : String(cur.target_doc), after: JSON.stringify(p.after), quote, why, origin: p.origin, createdAt }
      } else if (p.target === "note") {
        const cur = getNote(db, p.noteId)
        const body = cur.body_target === null ? null : String(cur.body_target)
        if (body !== p.was) throw new RequestError(409, `note ${p.noteId} changed since it was read`)
        if (body === p.after) throw new RequestError(400, `propose: note ${p.noteId} is already this text`)
        row = { id: nextId(db), target: "note", segmentId: null, noteId: p.noteId, term: null, baseVersion: null, before: body, after: p.after, quote, why, origin: p.origin, createdAt }
      } else if (p.target === "new_note") {
        const cur = getSegment(db, p.segmentId)
        if (cur.version !== p.expectVersion) throw new RequestError(409, `paragraph ${p.segmentId} changed since it was read`)
        if (/[\r\n]/.test(p.quote)) throw new RequestError(400, "propose: a note is at words within one block of the translation")
        if (once(String(cur.target_text ?? ""), p.quote) === null) throw new RequestError(400, `propose: “${p.quote}” is not once in ¶${p.segmentId}'s translation`)
        row = { id: nextId(db), target: "new_note", segmentId: p.segmentId, noteId: null, term: null, baseVersion: p.expectVersion, before: String(cur.target_doc), after: p.after, quote: p.quote, why, origin: p.origin, createdAt }
      } else {
        const now = termNow(db, p.term)
        if (!isDeepStrictEqual(now, p.was && kept(p.was))) throw new RequestError(409, `“${p.term}” changed since it was read`)
        if (isDeepStrictEqual(now, kept(p.after))) throw new RequestError(400, `propose: “${p.term}” is so already`)
        row = { id: nextId(db), target: "term", segmentId: null, noteId: null, term: p.term, baseVersion: null, before: now && JSON.stringify(now), after: JSON.stringify(kept(p.after)), quote: null, why, origin: p.origin, createdAt }
      }
    }
    db.prepare("INSERT INTO proposal(id, target, segment_id, note_id, term, base_version, before, after, quote, why, origin, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      .run(row.id, row.target, row.segmentId, row.noteId, row.term, row.baseVersion, row.before, row.after, row.quote, row.why, row.origin, row.createdAt)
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
    const step = (name: Writing, done: Exclude<Done, { unchanged: true }>) => ({ name, params: done.forward, segmentIds: done.segmentIds })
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
      if (p.edited !== undefined && typeof p.edited === "object" && "type" in p.edited ? !docText(p.edited).trim() : typeof p.edited === "string" && !p.edited.trim())
        throw new RequestError(400, "acceptProposal: an edit cannot be empty; turn the proposal down instead")
      const conflict = (what: string) => new RequestError(409, `${what} changed since it was proposed, in the words it changes: edit it in, or turn it down`)
      /** Read at the paragraph's version the translator saw (a translation, a new note): an edit says which. */
      const atVersion = (segment: Row) => {
        if (p.was !== undefined) throw new RequestError(400, "acceptProposal: a paragraph is read at its version (expectVersion)")
        if (p.expectVersion !== undefined && segment.version !== p.expectVersion) throw new RequestError(409, `paragraph ${String(segment.id)} changed since it was read`)
        if (p.edited !== undefined && p.expectVersion === undefined) throw new RequestError(400, "acceptProposal: an edit says the version of the paragraph it was made over (expectVersion)")
      }
      /** Read as the translator saw it (a note's text, a term's entry), having no version: an edit says what. */
      const asSeen = (now: unknown, what: string) => {
        if (p.expectVersion !== undefined) throw new RequestError(400, `acceptProposal: ${what} has no version: it is read as it is (was)`)
        if (p.was !== undefined && !isDeepStrictEqual(p.was === null || typeof p.was === "string" ? p.was : kept(p.was), now)) throw new RequestError(409, `${what} changed since it was read`)
        if (p.edited !== undefined && p.was === undefined) throw new RequestError(400, `acceptProposal: an edit says what it was made over (was)`)
      }
      if (cur.target === "translation") {
        if (p.edited !== undefined && !(typeof p.edited === "object" && "type" in p.edited)) throw new RequestError(400, "acceptProposal: a translation is edited as a document")
        const segment = getSegment(db, Number(cur.segment_id))
        atVersion(segment)
        // the translation, not the version: a paragraph's version moves with its status, its source, a step taken back
        // and done again, where the text proposed over stands as it was
        const docOf = (stored: unknown): Doc | null => (stored === null ? null : Doc.parse(JSON.parse(String(stored))))
        const after = Doc.parse(JSON.parse(String(cur.after)))
        const merged = mergeDocs(docOf(cur.before), after, docOf(segment.target_doc))
        if (merged.kind === "conflict" && p.edited === undefined) throw conflict(`¶${String(cur.segment_id)}'s translation`)
        const proposed = merged.kind === "merged" ? merged.value : merged.kind === "clean" ? after : null
        const text = (p.edited as Doc | undefined) ?? proposed!
        done = write(db, { name: "updateSegment", params: { id: Number(cur.segment_id), targetDoc: text, status: "draft" } }, `¶${String(cur.segment_id)}`)
        taken = { id: p.id, resolution: proposed !== null && isDeepStrictEqual(text, proposed) ? "accepted" : "edited", closedAt: timeNow(db), step: step("updateSegment", done) }
      } else if (cur.target === "new_note") {
        if (p.edited !== undefined && typeof p.edited !== "string") throw new RequestError(400, "acceptProposal: a note is edited as its text")
        const segment = getSegment(db, Number(cur.segment_id))
        atVersion(segment)
        // the words it is at, in the translation now: where they were, if it is as it was, or the one place they are now
        const quote = String(cur.quote)
        const at = once(String(segment.target_text ?? ""), quote)
        if (at === null) throw new RequestError(409, `“${quote}” is not once in ¶${String(cur.segment_id)}'s translation now: the note has no place to be at`)
        const text = (p.edited as string | undefined)?.trim() ?? String(cur.after)
        done = write(db, { name: "addNote", params: { segmentId: Number(cur.segment_id), at: { start: at, end: at + quote.length, expectVersion: Number(segment.version) }, body: text } }, `¶${String(cur.segment_id)}`)
        taken = { id: p.id, resolution: text === cur.after ? "accepted" : "edited", closedAt: timeNow(db), step: step("addNote", done) }
      } else if (cur.target === "term") {
        if (p.edited !== undefined && !(typeof p.edited === "object" && !("type" in p.edited))) throw new RequestError(400, "acceptProposal: a term is edited as its entry")
        const term = String(cur.term)
        const now = termNow(db, term)
        asSeen(now, `“${term}”`)
        // an entry is set whole: taken over the entry it was proposed over, or not at all
        const before = cur.before === null ? null : TermEntry.parse(JSON.parse(String(cur.before)))
        if (!isDeepStrictEqual(now, before) && p.edited === undefined) throw conflict(`“${term}”`)
        const after = TermEntry.parse(JSON.parse(String(cur.after)))
        const entry = p.edited === undefined ? after : kept(p.edited as TermEntry)
        done = write(db, { name: "setGlossaryTerm", params: { bookId: bookOf(db), term, ...entry, was: now } }, `“${term}”`)
        taken = { id: p.id, resolution: isDeepStrictEqual(entry, after) ? "accepted" : "edited", closedAt: timeNow(db), step: step("setGlossaryTerm", done) }
      } else {
        if (p.edited !== undefined && typeof p.edited !== "string") throw new RequestError(400, "acceptProposal: a note is edited as its text")
        const note = getNote(db, Number(cur.note_id))
        const body = note.body_target === null ? null : String(note.body_target)
        asSeen(body, `note ${String(cur.note_id)}`)
        const merged = mergeTexts(cur.before === null ? null : String(cur.before), String(cur.after), body)
        if (merged.kind === "conflict" && p.edited === undefined) throw conflict(`note ${String(cur.note_id)}`)
        const proposed = merged.kind === "merged" ? merged.value : merged.kind === "clean" ? String(cur.after) : null
        const text = (p.edited as string | undefined)?.trim() ?? proposed!
        done = write(db, { name: "setNote", params: { id: Number(cur.note_id), body: text, was: { body } } }, `note ${String(cur.note_id)}`)
        taken = { id: p.id, resolution: text === proposed ? "accepted" : "edited", closedAt: timeNow(db), step: step("setNote", done) }
      }
    }
    close(db, cur, taken.resolution, taken.closedAt, done)
    return {
      result: null,
      forward: taken,
      inverse: { name: "unacceptProposal", params: { id: taken.id, step: { name: done.inverse.name, params: done.inverse.params, segmentIds: done.segmentIds } } },
      segmentIds: done.segmentIds,
    }
  },

  /** The way back from taking a proposal, and only that: what it wrote taken back, the proposal open again. */
  unacceptProposal(db, params) {
    const p = sent(Unaccept, "unacceptProposal", params)
    const cur = getProposal(db, p.id)
    const done = write(db, p.step, `proposal ${p.id}'s paragraph`)
    // a new note taken back is gone: the proposal is of none again
    db.prepare("UPDATE proposal SET state = 'open', resolution = NULL, closed_at = NULL, result_version = NULL, note_id = CASE target WHEN 'new_note' THEN NULL ELSE note_id END WHERE id = ?").run(p.id)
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
