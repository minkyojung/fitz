// Reading a book's database. Nothing here writes: the file is opened read-only, and every row is checked against
// the protocol before it leaves — a row that is not as docs/data-contract.md says is an error, never a guess.
import { existsSync } from "node:fs"
import { basename } from "node:path"
import { DatabaseSync } from "node:sqlite"

import { z } from "zod"

import { Checks, type Failure } from "../shared/checks.ts"
import { diffWords } from "../shared/diff-text.ts"
import { docText } from "../shared/doc.ts"
import { acceptedForms, missingForms, termPattern, tidyAliases } from "../shared/glossary-rule.ts"
import { mergeDocs, mergeTexts, type Merged } from "../shared/merge-text.ts"
import { runChecks } from "../shared/rules/index.ts"
import { AiRules, Book, Chapter, Cycle, Doc, EarlierTranslation, GlossaryTerm, Memo, Note, NO_RULES, Page, ProposalView, Schedule, Segment, TermEntry, TriageItem, Uses, WorkItem, type CycleItem, type GlossaryTermInBook } from "../shared/protocol.ts"
import { KeptInboxItem, WikiEntry, WikiFact, WikiSource, type Evidence, type KeptWiki } from "../shared/wiki.ts"
import { LATEST } from "./migrate.ts"

/** A request that cannot be answered as asked: 400 for what was sent, 404 for what is not there. */
export class RequestError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.name = "RequestError"
    this.status = status
  }
}

/** The database file, opened so that it cannot be written. A file that is not there is not created. */
export function openReadOnly(path: string): DatabaseSync {
  if (!existsSync(path)) throw new Error(`no book database at ${path}`)
  // others have the book open too: while one of them rebuilds what WAL shares, wait for it rather than fail
  return new DatabaseSync(path, { readOnly: true, timeout: 5000 })
}

/** `what` as the protocol has it, or an error naming it: the database holds something the contract does not allow. */
const checked = <S extends z.ZodType>(schema: S, what: string, make: () => unknown): z.infer<S> => {
  try {
    return schema.parse(make())
  } catch (e) {
    const why = e instanceof z.ZodError ? z.prettifyError(e) : e instanceof Error ? e.message : String(e)
    throw new Error(`${what} is not as the data contract says: ${why}`, { cause: e })
  }
}

/** Paragraphs with their draft, if one is kept. Followed by a WHERE on `s`. */
const SEGMENT_ROWS = `
  SELECT s.id, s.chapter_id, s.idx, s.kind, s.page_start, s.page_end, s.source_text, s.source_doc, s.ocr_text, s.target_text,
         s.target_doc, s.status, s.verified, s.version,
         ds.doc AS source_draft_doc, ds.base_version AS source_draft_base, ds.saved_at AS source_draft_saved,
         dt.doc AS target_draft_doc, dt.base_version AS target_draft_base, dt.saved_at AS target_draft_saved,
         sb.source_text AS source_before
  FROM segment s
  LEFT JOIN draft ds ON ds.segment_id = s.id AND ds.side = 'source'
  LEFT JOIN draft dt ON dt.segment_id = s.id AND dt.side = 'target'
  LEFT JOIN source_before sb ON sb.segment_id = s.id AND sb.flagged = 1 AND sb.seen_at IS NULL`

/** A row of SEGMENT_ROWS, with its boxes, as the protocol has a paragraph. */
const toSegment = (r: Record<string, unknown>, boxes: Record<string, unknown>[]): Segment =>
  checked(Segment, `paragraph ${r.id}`, () => ({
    id: r.id, chapterId: r.chapter_id, idx: r.idx, kind: r.kind, pageStart: r.page_start, pageEnd: r.page_end,
    sourceText: r.source_text, sourceDoc: JSON.parse(String(r.source_doc)), ocrText: r.ocr_text,
    boxes: boxes.map((b) => ({ pageNo: b.page_no, x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1 })),
    targetText: r.target_text, targetDoc: r.target_doc === null ? null : JSON.parse(String(r.target_doc)),
    status: r.status, verified: r.verified === 1, version: r.version,
    drafts: { source: draftOf(r, "source"), target: draftOf(r, "target") },
    sourceBefore: r.source_before,
  }))
const draftOf = (r: Record<string, unknown>, side: "source" | "target") =>
  r[`${side}_draft_doc`] === null ? null : { doc: JSON.parse(String(r[`${side}_draft_doc`])), baseVersion: r[`${side}_draft_base`], savedAt: r[`${side}_draft_saved`] }

const queries = new WeakMap<DatabaseSync, ReturnType<typeof prepareSegments>>()
function prepareSegments(db: DatabaseSync) {
  const rows = { chapter: db.prepare(`${SEGMENT_ROWS} WHERE s.chapter_id = ? ORDER BY s.idx`), one: db.prepare(`${SEGMENT_ROWS} WHERE s.id = ?`) }
  const boxes = {
    chapter: db.prepare("SELECT b.* FROM segment_box b JOIN segment s ON s.id = b.segment_id WHERE s.chapter_id = ? ORDER BY b.page_no"),
    one: db.prepare("SELECT * FROM segment_box WHERE segment_id = ? ORDER BY page_no"),
  }
  return { rows, boxes }
}

/** Paragraphs as the page is given them — each with its boxes on the scan and its draft — by chapter (in order) or by id. */
export function readSegments(db: DatabaseSync, by: "chapter" | "one", key: number): Segment[] {
  let q = queries.get(db)
  if (!q) queries.set(db, (q = prepareSegments(db)))
  const boxes = new Map<unknown, Record<string, unknown>[]>()
  for (const b of q.boxes[by].all(key)) boxes.set(b.segment_id, [...(boxes.get(b.segment_id) ?? []), b])
  return q.rows[by].all(key).map((r) => toSegment(r, boxes.get(r.id) ?? []))
}

/** A fact's evidence as the book keeps it (wiki_evidence). */
export const evidenceOf = (r: Record<string, unknown>): Evidence =>
  r.kind === "book" ? { kind: "book", segmentId: Number(r.segment_id), quote: String(r.quote) }
  : r.kind === "source" ? { kind: "source", sourceId: Number(r.source_id), quote: String(r.quote) }
  : { kind: "calc", text: String(r.text) }

/** The schedule of a book that has none set: no deadline, Monday to Friday, no days off. A value that is this is not kept. */
export const NO_SCHEDULE: Schedule = { deadline: null, workdays: [1, 2, 3, 4, 5], daysOff: [] }
/** Where in `meta` the book keeps each part of its schedule. */
export const SCHEDULE_KEYS = { deadline: "deadline", workdays: "workdays", daysOff: "days_off" } as const

/** A schedule's lists as they are kept: in order, without repeats. */
export const tidySchedule = (s: Schedule): Schedule =>
  ({ deadline: s.deadline, workdays: [...new Set(s.workdays)].sort((a, b) => a - b), daysOff: [...new Set(s.daysOff)].sort() })

/** The book's schedule, from `meta` (docs/cycles.md §2). Each part as setSchedule wrote it, or as if never set when it is
 *  not there — or is not as it may be (a book changed by hand): one part read so does not take the others with it. */
export function readSchedule(db: DatabaseSync): Schedule {
  const kept = <S extends z.ZodType>(key: string, schema: S, json: boolean): z.infer<S> | undefined => {
    const row = db.prepare("SELECT value FROM meta WHERE key = ?").get(key)
    if (!row) return undefined
    let value: unknown = row.value
    if (json) {
      try {
        value = JSON.parse(String(value))
      } catch {
        return undefined
      }
    }
    const parsed = schema.safeParse(value)
    return parsed.success ? parsed.data : undefined
  }
  return tidySchedule({
    deadline: kept(SCHEDULE_KEYS.deadline, Schedule.shape.deadline, false) ?? NO_SCHEDULE.deadline,
    workdays: kept(SCHEDULE_KEYS.workdays, Schedule.shape.workdays, true) ?? NO_SCHEDULE.workdays,
    daysOff: kept(SCHEDULE_KEYS.daysOff, Schedule.shape.daysOff, true) ?? NO_SCHEDULE.daysOff,
  })
}

/** What the book lets Claude do (docs/proposals.md §3), from `meta.ai_rules`, which holds the rules set to other than
 *  where they are while none is set. Each as the book sets it, or — set to none, or to what it may not be (a book changed
 *  by hand) — as none is set: one read so does not take the others with it. */
export function readAiRules(db: DatabaseSync): AiRules {
  let kept: Record<string, unknown> = {}
  const row = db.prepare("SELECT value FROM meta WHERE key = 'ai_rules'").get()
  try {
    const value: unknown = row ? JSON.parse(String(row.value)) : {}
    if (value !== null && typeof value === "object" && !Array.isArray(value)) kept = value as Record<string, unknown>
  } catch {
    // not JSON: as if none were set
  }
  return AiRules.parse(Object.fromEntries((Object.keys(NO_RULES) as (keyof AiRules)[]).map((rule) => {
    const value = AiRules.shape[rule].safeParse(kept[rule])
    return [rule, value.success ? value.data : NO_RULES[rule]]
  })))
}

/** The book's work items (docs/cycles.md §2), by week — the weeks in order, then those in none — and each week by its
 *  order. What each takes in is read here, never kept: the items of a chapter and kind that are not dropped cut it at
 *  their starts, in the order of its paragraphs, one from the beginning first. Two that start at the same paragraph (a
 *  merge brought them together) give it to the one made first; the other takes in nothing. */
export function readWorkItems(db: DatabaseSync): WorkItem[] {
  const rows = db.prepare(
    `SELECT w.*, coalesce(w.chapter_id, s.chapter_id) AS chapter, s.idx AS start_idx
     FROM work_item w LEFT JOIN segment s ON s.id = w.segment_id
     ORDER BY w.week IS NULL, w.week, w.ord, w.id`,
  ).all()
  const paragraphs = db.prepare("SELECT id FROM segment WHERE chapter_id = ? ORDER BY idx")
  const covers = new Map<number, { first: number; last: number }>()
  const cuts = new Map<string, Record<string, unknown>[]>()
  for (const r of rows) {
    if (r.state === "canceled") continue
    const key = `${String(r.chapter)} ${String(r.kind)}`
    cuts.set(key, [...(cuts.get(key) ?? []), r])
  }
  // where a cut is: its paragraph's place in the chapter, the beginning before all
  const at = (r: Record<string, unknown>) => (r.start_idx === null ? -1 : Number(r.start_idx))
  for (const items of cuts.values()) {
    items.sort((a, b) => at(a) - at(b) || Number(a.id) - Number(b.id))
    const ids = paragraphs.all(Number(items[0]!.chapter)).map((p) => Number(p.id))
    items.forEach((r, i) => {
      if (i > 0 && at(items[i - 1]!) === at(r)) return
      const from = Math.max(at(r), 0)
      const next = items.slice(i + 1).find((later) => at(later) > at(r))
      const to = (next ? at(next) : ids.length) - 1
      if (from <= to) covers.set(Number(r.id), { first: ids[from]!, last: ids[to]! })
    })
  }
  return rows.map((r) =>
    checked(WorkItem, `work item ${String(r.id)}`, () => ({
      id: r.id, kind: r.kind, chapterId: r.chapter, startId: r.segment_id, covers: covers.get(Number(r.id)) ?? null,
      week: r.week, ord: r.ord, state: r.state, resolution: r.resolution, closedAt: r.closed_at, createdAt: r.created_at,
    })),
  )
}

const DAY_MS = 86_400_000
/** The day `days` after `day` (before, when negative). */
const addDays = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) + days * DAY_MS).toISOString().slice(0, 10)
/** As ISO 8601 numbers it: 1 Monday … 7 Sunday. */
const weekdayOf = (day: string) => new Date(`${day}T00:00:00Z`).getUTCDay() || 7
const mondayOf = (day: string) => addDays(day, 1 - weekdayOf(day))
/** Today in Korea (docs/states.md §6): with no summer time there, always nine hours ahead of UTC. */
export const koreanToday = (now = new Date()) => new Date(now.getTime() + 9 * 3_600_000).toISOString().slice(0, 10)
/** A text's words, as work is counted (docs/cycles.md §3): what blanks part. */
const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean).length
const POLISHED = new Set(["reviewed", "final"])

/** What the Cycle shows on `today`, a day in Korea (docs/cycles.md §3): the plan held against what is done. */
export function readCycle(db: DatabaseSync, today: string): Cycle {
  const schedule = readSchedule(db)
  const off = new Set(schedule.daysOff)
  /** The workdays from `from` to `to`, both in. */
  const workdays = (from: string, to: string) => {
    let n = 0
    for (let day = from; day <= to; day = addDays(day, 1)) if (schedule.workdays.includes(weekdayOf(day)) && !off.has(day)) n++
    return n
  }
  const week = mondayOf(today)
  const paragraphs = db.prepare("SELECT s.id, s.chapter_id, s.idx, s.source_text, s.status FROM segment s JOIN chapter c ON c.id = s.chapter_id ORDER BY c.idx, s.idx").all()
    .map((r) => ({ id: Number(r.id), chapterId: Number(r.chapter_id), idx: Number(r.idx), words: wordsIn(String(r.source_text)), drafted: r.status !== "untranslated", polished: POLISHED.has(String(r.status)) }))
  const byId = new Map(paragraphs.map((p) => [p.id, p]))
  type Paragraph = (typeof paragraphs)[number]
  const isDone = (kind: string, p: Paragraph) => (kind === "draft" ? p.drafted : p.polished)
  const sum = (ps: Paragraph[]) => ps.reduce((n, p) => n + p.words, 0)

  const taken = { draft: new Set<number>(), polish: new Set<number>() }
  const items = readWorkItems(db).filter((w) => w.state !== "canceled").map((w): CycleItem => {
    if (w.kind === "guide") return { ...w, words: 0, doneWords: 0, done: w.state === "done", carried: w.state !== "done" && w.week !== null && w.week < week, next: null }
    const first = w.covers ? byId.get(w.covers.first)!.idx : 0
    const last = w.covers ? byId.get(w.covers.last)!.idx : -1
    const range = paragraphs.filter((p) => p.chapterId === w.chapterId && p.idx >= first && p.idx <= last)
    for (const p of range) taken[w.kind].add(p.id)
    const done = range.every((p) => isDone(w.kind, p))
    return { ...w, words: sum(range), doneWords: sum(range.filter((p) => isDone(w.kind, p))), done, carried: !done && w.week !== null && w.week < week, next: range.find((p) => !isDone(w.kind, p))?.id ?? null }
  })
  const left = items.filter((w) => !w.done)
  const guided = new Set(items.filter((w) => w.kind === "guide").map((w) => w.chapterId))

  // the paragraphs that became drafted or polished, by changes still standing: each once, its words as the change had them
  const from = addDays(today, -13)
  const drafted = new Map<number, number>()
  const polished = new Map<number, number>()
  const changes = db.prepare("SELECT params, inverse_params FROM ops WHERE name = 'updateSegment' AND undone = 0 AND date(created_at, '+9 hours') BETWEEN ? AND ? ORDER BY id").all(from, today)
  for (const r of changes) {
    const now = JSON.parse(String(r.params)) as { id?: unknown; text?: unknown; status?: unknown }
    const was = (JSON.parse(String(r.inverse_params)) as { status?: unknown }).status
    if (typeof now.id !== "number" || typeof now.text !== "string" || typeof now.status !== "string" || typeof was !== "string") continue
    if (was === "untranslated" && now.status !== "untranslated") drafted.set(now.id, wordsIn(now.text))
    if (!POLISHED.has(was) && POLISHED.has(now.status)) polished.set(now.id, wordsIn(now.text))
  }
  const total = (words: Map<number, number>) => [...words.values()].reduce((n, w) => n + w, 0)

  return checked(Cycle, "the cycle", () => ({
    today, week, deadline: schedule.deadline,
    workdaysLeft: schedule.deadline === null ? null : workdays(today, schedule.deadline),
    book: { words: sum(paragraphs), drafted: sum(paragraphs.filter((p) => p.drafted)), polished: sum(paragraphs.filter((p) => p.polished)) },
    thisWeek: { wordsLeft: items.filter((w) => w.week === week || w.carried).reduce((n, w) => n + w.words - w.doneWords, 0), workdaysLeft: workdays(today, addDays(week, 6)) },
    plan: {
      undraftedOutside: sum(paragraphs.filter((p) => !p.drafted && !taken.draft.has(p.id))),
      unpolishedOutside: sum(paragraphs.filter((p) => !p.polished && !taken.polish.has(p.id))),
      chaptersWithoutGuide: new Set(paragraphs.map((p) => p.chapterId).filter((id) => !guided.has(id))).size,
      unscheduled: left.filter((w) => w.week === null).length,
      afterDeadline: schedule.deadline === null ? null : left.filter((w) => w.week !== null && w.week > mondayOf(schedule.deadline!)).length,
    },
    pace: { workdays: workdays(from, today), drafted: total(drafted), polished: total(polished) },
    items,
  }))
}

/** What is in the wiki's inbox (docs/wiki-inbox.md §2), open and closed — of one chapter, or of all — in the order of the
 *  book: by chapter, in a chapter what is of the chapter as a whole first, then by paragraph and by where the words are. */
export function readInbox(db: DatabaseSync, chapterId?: number): KeptInboxItem[] {
  return db.prepare(
    `SELECT w.*, coalesce(w.chapter_id, s.chapter_id) AS chapter FROM wiki_inbox w
     LEFT JOIN segment s ON s.id = w.segment_id JOIN chapter c ON c.id = coalesce(w.chapter_id, s.chapter_id)
     ${chapterId === undefined ? "" : "WHERE c.id = ?"}
     ORDER BY c.idx, s.idx IS NOT NULL, s.idx, w.src_start, w.id`,
  ).all(...(chapterId === undefined ? [] : [chapterId])).map((r) =>
    checked(KeptInboxItem, `inbox ${String(r.id)}`, () => {
      const common = { id: r.id, chapterId: r.chapter, segmentId: r.segment_id, parentId: r.parent_id, state: r.state, resolution: r.resolution, closedAt: r.closed_at, factId: r.fact_id, createdAt: r.created_at }
      if (r.kind === "note") return { kind: "note", ...common, anchor: { exact: r.src_exact, prefix: r.src_prefix ?? "", suffix: r.src_suffix ?? "", start: r.src_start, end: r.src_end }, version: r.version, body: r.body }
      return r.kind === "fact" ? { kind: "fact", ...common, fact: JSON.parse(String(r.payload)) } : { kind: "source", ...common, source: JSON.parse(String(r.payload)) }
    }),
  )
}

/** Where something waiting in the wiki's inbox may be taken (docs/wiki-inbox.md §3): the entries it is of — whose
 *  glossary terms are in the words chosen, that Claude's fact is about, of a source's fact — and their facts, a source's
 *  own fact first. */
export function matchInbox(db: DatabaseSync, id: number): { entryIds: number[]; factIds: number[] } {
  const item = db.prepare("SELECT kind, src_exact, payload FROM wiki_inbox WHERE id = ?").get(id)
  if (!item) throw new RequestError(404, `${id} is not in the wiki's inbox`)
  const payload = (item.payload === null ? {} : JSON.parse(String(item.payload))) as { entryIds?: number[]; factId?: number }
  const isFact = (factId: number | undefined) => factId !== undefined && db.prepare("SELECT 1 FROM wiki_fact WHERE id = ?").get(factId) !== undefined
  const first = item.kind === "source" && isFact(payload.factId) ? [payload.factId!] : []
  const entryIds =
    item.kind === "note" ? db.prepare("SELECT term, entry_id FROM glossary WHERE entry_id IS NOT NULL ORDER BY term").all().filter((r) => termPattern(String(r.term)).test(String(item.src_exact))).map((r) => Number(r.entry_id))
    : item.kind === "fact" ? (payload.entryIds ?? []).filter((entryId) => db.prepare("SELECT 1 FROM wiki_entry WHERE id = ?").get(entryId))
    : first.flatMap((factId) => db.prepare("SELECT entry_id FROM wiki_fact_entry WHERE fact_id = ? ORDER BY rowid").all(factId).map((r) => Number(r.entry_id)))
  const factsOf = db.prepare("SELECT fact_id FROM wiki_fact_entry WHERE entry_id = ? ORDER BY fact_id")
  const unique = [...new Set(entryIds)]
  return { entryIds: unique, factIds: [...new Set([...first, ...unique.flatMap((entryId) => factsOf.all(entryId).map((r) => Number(r.fact_id)))])] }
}

/** Whether something that came into Triage is left as it is (docs/triage.md §3), by the last row of `issue` of it: a
 *  note's at any version, a check's at the version of its paragraph it was left at — the paragraph changed, the same
 *  thing found in it again is open again. Read so, never kept: the row says what was decided, at what. */
export const isKept = (last: Record<string, unknown> | undefined, version: number | null): boolean =>
  last?.state === "canceled" && last.version === version

/** A source's change in a line: each change as it was → as it is. Words only taken out or only put in are shown with the
 *  words beside them, so that the line reads. `same`: what is said where no word changed. */
export function changeTitle(before: string, after: string, same = "The source changed since this was translated"): string {
  const parts = diffWords(before, after)
  const squash = (text: string) => text.replace(/\s+/g, " ").trim()
  const changes: string[] = []
  for (let i = 0; i < parts.length; ) {
    if (parts[i]!.kind === "same") {
      i++
      continue
    }
    const start = i
    let [was, now] = ["", ""]
    for (; i < parts.length && parts[i]!.kind !== "same"; i++) {
      if (parts[i]!.kind === "del") was += parts[i]!.text
      else now += parts[i]!.text
    }
    const beside = !squash(was) || !squash(now)
    const left = beside ? (parts[start - 1]?.text.match(/\S+\s*$/)?.[0] ?? "") : ""
    const right = beside ? (parts[i]?.text.match(/^\s*\S+/)?.[0] ?? "") : ""
    changes.push(`${squash(left + was + right)} → ${squash(left + now + right)}`)
  }
  return changes.join(" · ") || same
}

const docOf = (stored: unknown): Doc | null => (stored === null ? null : Doc.parse(JSON.parse(String(stored))))
const entryOf = (stored: unknown): TermEntry | null => (stored === null ? null : TermEntry.parse(JSON.parse(String(stored))))
/** A glossary term's entry as the glossary has it now, as a proposal keeps one (its other forms tidied); null for none. */
const termNow = (db: DatabaseSync, term: string): TermEntry | null => {
  const row = db.prepare("SELECT translation, aliases, kind FROM glossary WHERE term = ?").get(term)
  return row ? TermEntry.parse({ translation: row.translation, aliases: tidyAliases(row.aliases === null ? null : String(row.aliases)), kind: row.kind }) : null
}
/** A term's entry in a line: its agreed form and the others, and what it names unless that is nothing in particular. */
const entryLine = (entry: TermEntry) => [entry.translation || "—", entry.aliases].filter(Boolean).join(", ") + (entry.kind === "other" ? "" : ` · ${entry.kind}`)
/** Where some words are in a text: the one place they are, or none where they are not there once. */
const once = (text: string, words: string): number | null => {
  const at = text.indexOf(words)
  return at !== -1 && text.indexOf(words, at + 1) === -1 ? at : null
}
/** A proposal's texts then and proposed, as they read: a translation's; a note's; a new note's — the translation it was
 *  proposed over, and the note; a term's entry, in a line. */
function proposedTexts(r: Record<string, unknown>): { before: string | null; after: string } {
  switch (r.target) {
    case "translation": return { before: docOf(r.before) && docText(docOf(r.before)!), after: docText(docOf(r.after)!) }
    case "new_note": return { before: docText(docOf(r.before)!), after: String(r.after) }
    case "term": return { before: entryOf(r.before) && entryLine(entryOf(r.before)!), after: entryLine(entryOf(r.after)!) }
    default: return { before: r.before === null ? null : String(r.before), after: String(r.after) }
  }
}
const firstLine = (text: string) => text.split("\n").map((line) => line.trim()).find(Boolean) ?? ""
/** What a proposal changes, in a line: a translation's change, or a draft where there was none; a note's; a new note at
 *  its words; a term's entry. */
function proposalTitle(r: Record<string, unknown>): string {
  const { before, after } = proposedTexts(r)
  const change = before?.trim() ? changeTitle(before, after, "Spacing or marks change") : firstLine(after)
  switch (r.target) {
    case "note": return `Note ${String(r.note_id)}: ${change}`
    case "new_note": return `New note at “${String(r.quote)}”: ${firstLine(after)}`
    case "term": return before ? `${String(r.term)}: ${before} → ${after}` : `${String(r.term)}: ${after} (new)`
    default: return before?.trim() ? change : `Draft: ${change}`
  }
}

/** What came into the book (docs/triage.md §1, §4), read where it is, open and closed, in the order of the book: by
 *  chapter and paragraph, and in a paragraph its source's change, its notes, then what the checks found. A check's result
 *  is of the turn's verdict, and stands while its paragraph is at the version it was found at: one changed since is
 *  gone, as it is fixed or looked at again. Verdicts from before 2026-12-20 say no version, and are not read. */
export function readTriage(db: DatabaseSync): TriageItem[] {
  const place = new Map(db.prepare("SELECT s.id, s.chapter_id, s.version, c.idx AS chapter, s.idx FROM segment s JOIN chapter c ON c.id = s.chapter_id").all()
    .map((r) => [Number(r.id), { chapterId: Number(r.chapter_id), version: Number(r.version), order: [Number(r.chapter), Number(r.idx)] }]))
  const last = new Map(db.prepare("SELECT * FROM issue ORDER BY id").all().map((r) => [r.kind === "note" ? String(r.ref) : `${String(r.segment_id)}:${String(r.ref)}`, r]))
  const found: { order: (number | string)[]; item: TriageItem }[] = []
  // what is of no paragraph — a glossary term proposed — comes before the book's
  const add = (segmentId: number | null, rank: number, then: number | string, item: Omit<TriageItem, "segmentId" | "chapterId">) => {
    const at = segmentId === null ? { order: [-1, -1], chapterId: null } : place.get(segmentId)!
    found.push({ order: [...at.order, rank, then], item: checked(TriageItem, item.key, () => ({ ...item, segmentId, chapterId: at.chapterId })) })
  }
  const kept = (row: Record<string, unknown> | undefined, version: number | null) =>
    isKept(row, version)
      ? { state: "canceled" as const, resolution: "kept" as const, closedAt: String(row!.closed_at), issueId: Number(row!.id) }
      : { state: "open" as const, resolution: null, closedAt: null, issueId: null }

  for (const r of db.prepare("SELECT b.segment_id, b.source_text AS was, b.seen_at, s.source_text AS now FROM source_before b JOIN segment s ON s.id = b.segment_id WHERE b.flagged = 1").all()) {
    const seen = r.seen_at !== null
    add(Number(r.segment_id), 0, 0, {
      key: `source:${String(r.segment_id)}`, kind: "source", title: changeTitle(String(r.was), String(r.now)), words: null, ref: null, version: null,
      state: seen ? "done" : "open", resolution: seen ? "seen" : null, at: null, closedAt: seen ? String(r.seen_at) : null, issueId: null, proposalId: null,
    })
  }
  for (const r of db.prepare("SELECT id, segment_id, body_source, created_at FROM note WHERE kind = 'author' AND anchored = 0").all()) {
    const ref = `note:${String(r.id)}`
    const line = String(r.body_source ?? "").split("\n").map((l) => l.trim()).find(Boolean)
    add(Number(r.segment_id), 1, Number(r.id), {
      key: ref, kind: "note", title: `Author's note ${String(r.id)} has no place${line ? `: “${line}”` : ""}`, words: null, ref, version: null,
      at: String(r.created_at), proposalId: null, ...kept(last.get(ref), null),
    })
  }
  const keys = new Set<string>()
  for (const r of db.prepare("SELECT checks FROM agent_turn WHERE checks IS NOT NULL ORDER BY rowid").all()) {
    let verdict: Checks
    try {
      verdict = Checks.parse(JSON.parse(String(r.checks)))
    } catch {
      continue // a verdict that cannot be read says nothing found
    }
    if (verdict.error !== undefined || !verdict.versions) continue
    for (const failure of verdict.rounds.at(-1) ?? []) {
      const version = place.get(failure.segmentId)?.version
      if (version === undefined || verdict.versions[String(failure.segmentId)] !== version) continue
      const ref = failure.kind === "term" ? `term:${failure.term}` : `note:${failure.noteId}`
      const key = `check:${failure.segmentId}:${ref}`
      if (keys.has(key)) continue
      keys.add(key)
      add(failure.segmentId, 2, ref, {
        key, kind: "check",
        title: failure.kind === "term"
          ? `${failure.term}: the translation has none of ${failure.forms.join(", ")}`
          : `${failure.noteKind === "author" ? "Author's" : "Translator's"} note ${failure.noteId} lost the words it was at: “${failure.quote}”`,
        words: failure.kind === "term" ? failure.term : null, ref, version, at: null, proposalId: null, ...kept(last.get(`${failure.segmentId}:${ref}`), version),
      })
    }
  }
  // a proposal, at its paragraph — a note's where the note is now; a term's, of none; one of a note taken away has
  // none to be at, and is not listed
  for (const r of db.prepare("SELECT p.*, coalesce(p.segment_id, n.segment_id) AS paragraph FROM proposal p LEFT JOIN note n ON n.id = p.note_id").all()) {
    if (r.paragraph === null && r.target !== "term") continue
    add(r.paragraph === null ? null : Number(r.paragraph), 3, Number(r.id), {
      key: `proposal:${String(r.id)}`, kind: "proposal", title: proposalTitle(r), words: null, ref: null, version: null,
      state: r.state as TriageItem["state"], resolution: r.resolution as TriageItem["resolution"], at: String(r.created_at), closedAt: r.closed_at === null ? null : String(r.closed_at), issueId: null, proposalId: Number(r.id),
    })
  }
  const before = (a: (number | string)[], b: (number | string)[]): number => {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! < b[i]! ? -1 : 1
    return 0
  }
  return found.sort((a, b) => before(a.order, b.order)).map((f) => f.item)
}

/** A note placed in a translation, and the words it is placed at (data contract §4: the place is the text itself). */
const PlacedNote = z.strictObject({ id: z.int(), kind: z.enum(["author", "translator"]), quote: z.string().min(1) })
export type PlacedNote = z.infer<typeof PlacedNote>

/** A memo as the page is given it: its anchor is into its own side's text, whichever that is (the prototype's columns
 *  are named for the source). */
const toMemo = (r: Record<string, unknown>): Memo =>
  checked(Memo, `memo ${String(r.id)}`, () => ({
    id: r.id, segmentId: r.segment_id, side: r.side,
    anchor: r.src_exact === null ? null : { exact: r.src_exact, prefix: r.src_prefix ?? "", suffix: r.src_suffix ?? "", start: r.src_start, end: r.src_end },
    body: r.body, kind: r.kind, external: r.external === 1, done: r.resolved === 1, author: r.author, createdAt: r.created_at,
  }))

const toNote = (r: Record<string, unknown>): Note =>
  checked(Note, `note ${String(r.id)}`, () => {
    const anchor = (side: "src" | "tgt") =>
      r[`${side}_exact`] === null ? null : { exact: r[`${side}_exact`], prefix: r[`${side}_prefix`] ?? "", suffix: r[`${side}_suffix`] ?? "", start: r[`${side}_start`], end: r[`${side}_end`] }
    return {
      id: r.id, segmentId: r.segment_id, kind: r.kind, sourceAnchor: anchor("src"), targetAnchor: anchor("tgt"),
      // a page 0 is none: the import found no number
      bodySource: r.body_source, body: r.body_target, linked: r.anchored === 1, page: r.orig_page || null, quote: r.orig_quote,
    }
  })

/** A paragraph a search found: where it is, and the text it was found in. */
export interface Found {
  id: number
  chapterId: number
  chapterTitle: string
  text: string
}

export type BookReader = ReturnType<typeof openBook>

export function openBook(path: string) {
  const db = openReadOnly(path)
  try {
    // per connection, not kept in the file (data contract §1)
    db.exec("PRAGMA foreign_keys = ON")
    // a database from before paragraph versions has no guard against one writer overwriting another: refuse it
    if (!db.prepare("PRAGMA table_info(segment)").all().some((c) => c.name === "version"))
      throw new Error(`${path} has no paragraph versions (segment.version)`)
    // the book is brought to this app's version before it is opened (migrate.ts); anything else is not read
    const version = Number(Object.values(db.prepare("PRAGMA user_version").get() ?? {})[0])
    if (version !== LATEST) throw new Error(`${path} is at book version ${version}, and this app reads version ${LATEST}`)
    const bookRow = db.prepare("SELECT id, title, author FROM book ORDER BY id LIMIT 1")
    const principlesRow = db.prepare("SELECT value FROM meta WHERE key = 'translator_principles'")
    const first = bookRow.get()
    if (!first) throw new Error(`${path} has no book in it`)
    const bookId = Number(first.id)

    const chapterRows = db.prepare(
      `SELECT c.id, c.idx, c.title, c.start_page,
              count(s.id) AS segments,
              coalesce(sum(s.target_doc IS NOT NULL), 0) AS translated,
              coalesce(sum(s.status IN ('reviewed', 'final')), 0) AS confirmed,
              coalesce(sum(s.verified = 1), 0) AS verified,
              (SELECT count(*) FROM source_before b JOIN segment t ON t.id = b.segment_id WHERE t.chapter_id = c.id AND b.flagged = 1 AND b.seen_at IS NULL) AS source_changed
       FROM chapter c LEFT JOIN segment s ON s.chapter_id = c.id
       WHERE c.book_id = ? GROUP BY c.id ORDER BY c.idx`,
    )
    const chapterExists = db.prepare("SELECT 1 FROM chapter WHERE id = ? AND book_id = ?")
    const pageRows = db.prepare("SELECT page_no, pdf_index, image_path FROM page WHERE book_id = ? ORDER BY pdf_index")
    const glossaryRows = db.prepare("SELECT term, translation, aliases, kind FROM glossary WHERE book_id = ? ORDER BY term COLLATE NOCASE")
    const sourceTexts = db.prepare("SELECT s.id, s.chapter_id, s.source_text FROM segment s JOIN chapter c ON c.id = s.chapter_id WHERE c.book_id = ? ORDER BY c.idx, s.idx")
    const usedRows = db.prepare("SELECT s.id, s.chapter_id, s.source_text, s.target_text FROM segment s JOIN chapter c ON c.id = s.chapter_id WHERE c.book_id = ? ORDER BY c.idx, s.idx")
    const notes = (where: string) => db.prepare(`SELECT n.* FROM note n JOIN segment s ON s.id = n.segment_id JOIN chapter c ON c.id = s.chapter_id WHERE c.book_id = ? AND ${where} ORDER BY c.idx, s.idx, n.src_start IS NULL, n.src_start, n.id`)
    const chapterNotes = notes("c.id = ?")
    const oneNote = notes("n.id = ?")
    const unlinkedNotes = notes("n.kind = 'author' AND n.anchored = 0")
    // in the order of the book; in a paragraph, the source's before the translation's, each by where it is
    const chapterMemos = db.prepare("SELECT m.* FROM comment m JOIN segment s ON s.id = m.segment_id WHERE s.chapter_id = ? AND m.parent_id IS NULL ORDER BY s.idx, m.side, m.src_start IS NULL, m.src_start, m.id")
    const noteRows = db.prepare("SELECT id, kind, tgt_exact AS quote FROM note WHERE segment_id = ? AND tgt_exact <> '' ORDER BY id")
    const glossary = () => glossaryRows.all(bookId).map((r) => checked(GlossaryTerm, `glossary entry ${String(r.term)}`, () => ({ ...r, aliases: r.aliases ?? "" })))
    // instr: the exact text, case and all. The column is chosen here, never from what was asked.
    const search = {
      source: db.prepare("SELECT s.id, s.chapter_id, c.title, s.source_text AS text FROM segment s JOIN chapter c ON c.id = s.chapter_id WHERE c.book_id = ? AND instr(s.source_text, ?) > 0 ORDER BY c.idx, s.idx"),
      target: db.prepare("SELECT s.id, s.chapter_id, c.title, s.target_text AS text FROM segment s JOIN chapter c ON c.id = s.chapter_id WHERE c.book_id = ? AND instr(s.target_text, ?) > 0 ORDER BY c.idx, s.idx"),
    }

    return {
      getBook(): Book {
        return checked(Book, "the book", () => {
          const r = bookRow.get()
          return { id: r?.id, title: r?.title, author: r?.author }
        })
      },

      /** The translator's principles, as the book keeps them; null when it keeps none (docs/settings.md §2.3). */
      principles(): string | null {
        const r = principlesRow.get()
        return r ? String(r.value) : null
      },

      /** What the book lets Claude do. */
      aiRules: (): AiRules => readAiRules(db),

      /** What came into the book, open and closed, in the order of the book (docs/triage.md §4). */
      triage: (): TriageItem[] => readTriage(db),

      /** The book's schedule: its deadline, the days of the week worked and the days off. */
      schedule: (): Schedule => readSchedule(db),

      /** The book's work items, each with what it takes in now. */
      workItems: (): WorkItem[] => readWorkItems(db),

      /** What the Cycle shows on `today`, a day in Korea. */
      cycle: (today: string): Cycle => readCycle(db, today),

      /** Where something waiting in the wiki's inbox may be taken. */
      matchInbox: (id: number) => matchInbox(db, id),

      /** What is in the wiki's inbox of a chapter, open and closed, in the order of the book. */
      inbox: (chapterId: number): KeptInboxItem[] => readInbox(db, chapterId),

      /** Chapters in book order with their counts. */
      listChapters(): Chapter[] {
        return chapterRows.all(bookId).map((r) =>
          checked(Chapter, `chapter ${r.id}`, () => ({
            id: r.id, idx: r.idx, title: r.title, startPage: r.start_page,
            segmentCount: r.segments, translatedCount: r.translated, confirmedCount: r.confirmed, verifiedCount: r.verified, sourceChangedCount: r.source_changed,
          })),
        )
      },

      /** A chapter's paragraphs in order. */
      listSegments(chapterId: number): Segment[] {
        if (!chapterExists.get(chapterId, bookId)) throw new RequestError(404, `chapter ${chapterId} not found`)
        return readSegments(db, "chapter", chapterId)
      },

      /** The paragraphs with these ids, in book order. One that is not there is a 404 naming it. */
      getSegments(ids: number[]): Segment[] {
        const found = ids.map((id) => {
          const [segment] = readSegments(db, "one", id)
          if (!segment) throw new RequestError(404, `paragraph ${id} not found`)
          return segment
        })
        const order = new Map(chapterRows.all(bookId).map((c, i) => [c.id, i]))
        return found.sort((a, b) => (order.get(a.chapterId) ?? 0) - (order.get(b.chapterId) ?? 0) || a.idx - b.idx)
      },

      /** The book's wiki: its entries, each with the glossary's terms that name it; its facts, by when (those with no date
       *  last), each with what it is about and its evidence in order; its sources. */
      getWiki(): KeptWiki {
        const names = new Map<number, string[]>()
        for (const r of db.prepare("SELECT entry_id, term FROM glossary WHERE entry_id IS NOT NULL ORDER BY term").all()) names.set(Number(r.entry_id), [...(names.get(Number(r.entry_id)) ?? []), String(r.term)])
        const about = new Map<number, number[]>()
        for (const r of db.prepare("SELECT fact_id, entry_id FROM wiki_fact_entry ORDER BY rowid").all()) about.set(Number(r.fact_id), [...(about.get(Number(r.fact_id)) ?? []), Number(r.entry_id)])
        const evidence = new Map<number, Evidence[]>()
        for (const r of db.prepare("SELECT * FROM wiki_evidence ORDER BY fact_id, ord").all()) evidence.set(Number(r.fact_id), [...(evidence.get(Number(r.fact_id)) ?? []), evidenceOf(r)])
        // the chapter a fact is said in: that of the first paragraph it quotes, in the order of the book — read, never kept
        const chapters = new Map<number, number>()
        for (const r of db.prepare("SELECT e.fact_id, s.chapter_id FROM wiki_evidence e JOIN segment s ON s.id = e.segment_id JOIN chapter c ON c.id = s.chapter_id ORDER BY c.idx, s.idx").all())
          if (!chapters.has(Number(r.fact_id))) chapters.set(Number(r.fact_id), Number(r.chapter_id))
        return {
          entries: db.prepare("SELECT * FROM wiki_entry ORDER BY id").all().map((r) =>
            checked(WikiEntry, `entry ${String(r.id)}`, () => ({ id: r.id, kind: r.kind, name: r.name, names: names.get(Number(r.id)) ?? [], ...(r.summary !== null && { summary: r.summary }) })),
          ),
          facts: db.prepare("SELECT * FROM wiki_fact ORDER BY date IS NULL, replace(date, '~', ''), id").all().map((r) =>
            checked(WikiFact, `fact ${String(r.id)}`, () => ({
              id: r.id, text: r.text, ...(r.date !== null && { date: r.date }), tags: JSON.parse(String(r.tags)),
              ...(chapters.has(Number(r.id)) && { chapter: chapters.get(Number(r.id)) }), entryIds: about.get(Number(r.id)) ?? [], evidence: evidence.get(Number(r.id)) ?? [],
            })),
          ),
          sources: db.prepare("SELECT * FROM wiki_source ORDER BY id").all().map((r) =>
            checked(WikiSource, `source ${String(r.id)}`, () => ({ id: r.id, tier: r.tier, title: r.title, publisher: r.publisher, url: r.url, citesThisBook: r.cites_this_book === 1 })),
          ),
          inbox: readInbox(db),
        }
      },

      /** The translation a paragraph had when it was at `version` — one of its own versions, as a record of that time
       *  kept it — or null for none yet (docs/records.md §3.4): the translation replaced next after it, or, where none
       *  was replaced since, the one it has now. Only for versions since they are kept with what is replaced (book
       *  version 7), and not across a split or a join, which bring two paragraphs' translations under one. */
      translationAt(segmentId: number, version: number): Doc | null {
        const [segment] = readSegments(db, "one", segmentId)
        if (!segment) throw new RequestError(404, `paragraph ${segmentId} not found`)
        if (version > segment.version) throw new RequestError(400, `paragraph ${segmentId} has not been at version ${version}`)
        const replaced = db.prepare("SELECT target_doc FROM segment_version WHERE segment_id = ? AND version >= ? ORDER BY version, id LIMIT 1").get(segmentId, version)
        if (!replaced) return segment.targetDoc
        return replaced.target_doc === null ? null : checked(Doc, `a translation ¶${segmentId} had`, () => JSON.parse(String(replaced.target_doc)))
      },

      /** Where the book has these words in its source, in the order of the book, and whether each place's translation has
       *  the glossary's form for them — found and judged as the checks do (shared/glossary-rule.ts), so that every
       *  paragraph a check names is here, and judged as the check judged it (docs/triage.md §4). */
      usesOf(words: string): Uses {
        const entry = db.prepare("SELECT term, translation, aliases FROM glossary WHERE book_id = ? AND term = ? COLLATE NOCASE").get(bookId, words)
        const glossed = entry && String(entry.translation).trim() ? { term: String(entry.term), translation: String(entry.translation), aliases: entry.aliases === null ? null : String(entry.aliases) } : null
        const pattern = termPattern(words)
        const places = usedRows.all(bookId).filter((r) => pattern.test(String(r.source_text))).map((r) => {
          const target = r.target_text === null ? null : String(r.target_text)
          return {
            segmentId: r.id, chapterId: r.chapter_id, source: r.source_text, target,
            asGlossary: glossed && target?.trim() ? missingForms([glossed], target).length === 0 : null,
          }
        })
        return checked(Uses, `where the book has “${words}”`, () => ({ words, forms: glossed ? acceptedForms(glossed) : [], places }))
      },

      /** The translations a paragraph had before the one it has, the last replaced first: each as a record of what was
       *  replaced kept it, those of paragraphs joined to it with them. A time with no translation is none of them. */
      earlierTranslations(segmentId: number): EarlierTranslation[] {
        if (!db.prepare("SELECT 1 FROM segment WHERE id = ?").get(segmentId)) throw new RequestError(404, `paragraph ${segmentId} not found`)
        return db.prepare("SELECT target_doc, saved_at FROM segment_version WHERE segment_id = ? AND target_doc IS NOT NULL ORDER BY id DESC").all(segmentId)
          .map((r) => checked(EarlierTranslation, `a translation ¶${segmentId} had`, () => ({ text: docText(Doc.parse(JSON.parse(String(r.target_doc)))), replacedAt: r.saved_at })))
      },

      /** A proposal as Triage shows it (docs/proposals.md §4): who proposed it, the texts then, proposed and now, and —
       *  open — what taking it as it is would write now, worked out as the taking works it out (shared/merge-text.ts). */
      proposal(id: number): ProposalView {
        const r = db.prepare("SELECT * FROM proposal WHERE id = ?").get(id)
        if (!r) throw new RequestError(404, `proposal ${id} not found`)
        const op = db.prepare("SELECT actor, model, conversation_id FROM ops WHERE name = 'propose' AND json_extract(params, '$.id') = ? AND undone = 0 ORDER BY id DESC LIMIT 1").get(id)
        const { before, after } = proposedTexts(r)
        const open = r.state === "open"
        // where it is, what there is now, and — open — what taking it as it is would do: as acceptProposal works it out
        let where: { segmentId: unknown; chapterId: unknown } | null = null
        let now: string | null = null
        let outcome: Merged<unknown>["kind"] | null = null
        let result: string | null = null
        let findings: Failure[] | null = null
        if (r.target === "translation" || r.target === "new_note") {
          const s = db.prepare("SELECT id, chapter_id, source_text, target_doc FROM segment WHERE id = ?").get(Number(r.segment_id))!
          where = { segmentId: s.id, chapterId: s.chapter_id }
          const current = docOf(s.target_doc)
          now = current && docText(current)
          if (open && r.target === "translation") {
            const merged: Merged<Doc> = mergeDocs(docOf(r.before), docOf(r.after)!, current)
            outcome = merged.kind
            result = merged.kind === "clean" ? after : merged.kind === "merged" ? docText(merged.value) : null
            // what taking it now would make wrong, as Claude's turns are checked: from what there is now to what it writes
            if (result !== null) {
              const placedNotes = (segmentId: number) => noteRows.all(segmentId).map((n) => checked(PlacedNote, `note ${String(n.id)}`, () => ({ ...n })))
              findings = runChecks([{ segmentId: Number(s.id), source: String(s.source_text), before: now ?? "", after: result }], { glossary: glossary(), placedNotes })
            }
          } else if (open) {
            // a new note: at its words where they are once in the translation now
            const placed = once(now ?? "", String(r.quote)) !== null
            outcome = !placed ? "conflict" : JSON.stringify(docOf(r.before)) === JSON.stringify(current) ? "clean" : "merged"
            result = placed ? after : null
          }
        } else if (r.target === "note") {
          // a note taken away has neither a place nor a text, and is taken no more
          const n = db.prepare("SELECT n.segment_id, s.chapter_id, n.body_target FROM note n JOIN segment s ON s.id = n.segment_id WHERE n.id = ?").get(Number(r.note_id))
          if (n) {
            where = { segmentId: n.segment_id, chapterId: n.chapter_id }
            now = n.body_target === null ? null : String(n.body_target)
            if (open) {
              const merged = mergeTexts(r.before === null ? null : String(r.before), after, now)
              outcome = merged.kind
              result = merged.kind === "clean" ? after : merged.kind === "merged" ? merged.value : null
            }
          }
        } else {
          // a term's entry is set whole: over the entry it was proposed over, or not at all
          const current = termNow(db, String(r.term))
          now = current && entryLine(current)
          if (open) {
            outcome = JSON.stringify(current) === JSON.stringify(entryOf(r.before)) ? "clean" : "conflict"
            result = outcome === "clean" ? after : null
          }
        }
        return checked(ProposalView, `proposal ${id}`, () => ({
          id: r.id, target: r.target, segmentId: where?.segmentId ?? null, chapterId: where?.chapterId ?? null, noteId: r.note_id, term: r.term, origin: r.origin,
          by: op?.actor ?? null, model: op?.model ?? null, conversationId: op?.conversation_id ?? null, why: r.why, quote: r.quote,
          before, after, now, baseVersion: r.base_version, state: r.state, resolution: r.resolution, createdAt: r.created_at, closedAt: r.closed_at, outcome, result, findings,
        }))
      },

      /** The proposal a tool call of Claude's made, standing: its number, or null for none (docs/proposals.md §4). */
      proposalOf(toolUseId: string): number | null {
        const row = db.prepare("SELECT json_extract(params, '$.id') AS id FROM ops WHERE name = 'propose' AND tool_use_id = ? AND undone = 0 ORDER BY id DESC LIMIT 1").get(toolUseId)
        return row ? Number(row.id) : null
      },

      /** The version each of these paragraphs is at, by id; one that is not there any more has none. */
      segmentVersions(ids: number[]): Record<number, number> {
        if (!ids.length) return {}
        const rows = db.prepare(`SELECT id, version FROM segment WHERE id IN (${ids.map(() => "?").join(",")})`).all(...ids)
        return Object.fromEntries(rows.map((r) => [Number(r.id), Number(r.version)]))
      },

      /** The scanned pages in the order of the PDF. Only the file's name is kept of where the import put the picture:
       *  the server gives it from the book's pages folder (data contract §6). */
      listPages(): Page[] {
        return pageRows.all(bookId).map((r) =>
          checked(Page, `page ${r.page_no}`, () => ({ pageNo: r.page_no, pdfIndex: r.pdf_index, image: `/pages/${encodeURIComponent(basename(String(r.image_path)))}` })),
        )
      },

      /** The book's glossary, by term. */
      listGlossary(): GlossaryTerm[] {
        return glossary()
      },

      /** The glossary, and where each term is in the source, found as the checks find it (shared/glossary-rule.ts). */
      glossaryInBook(): GlossaryTermInBook[] {
        const paragraphs = sourceTexts.all(bookId)
        return glossary().map((entry) => {
          const pattern = termPattern(entry.term)
          const found = paragraphs.filter((p) => pattern.test(String(p.source_text)))
          return { ...entry, mentions: found.length, first: found[0] ? { segmentId: Number(found[0].id), chapterId: Number(found[0].chapter_id) } : null }
        })
      },

      /** A chapter's notes, in the order of the text. */
      /** A note of the book, by its id; null when there is none. */
      getNote(id: number): Note | null {
        const row = oneNote.get(bookId, id)
        return row ? toNote(row) : null
      },

      listNotes(chapterId: number): Note[] {
        if (!chapterExists.get(chapterId, bookId)) throw new RequestError(404, `chapter ${chapterId} not found`)
        return chapterNotes.all(bookId, chapterId).map(toNote)
      },

      /** A chapter's memos, in the order of the text. */
      listMemos(chapterId: number): Memo[] {
        if (!chapterExists.get(chapterId, bookId)) throw new RequestError(404, `chapter ${chapterId} not found`)
        return chapterMemos.all(chapterId).map(toMemo)
      },

      /** The author's notes the import could not tie to a paragraph. */
      listUnlinkedNotes(): Note[] {
        return unlinkedNotes.all(bookId).map(toNote)
      },

      /** The notes placed in a paragraph's translation, with the words each is placed at. */
      placedNotes(segmentId: number): PlacedNote[] {
        return noteRows.all(segmentId).map((r) => checked(PlacedNote, `note ${String(r.id)}`, () => ({ ...r })))
      },

      /** The paragraphs whose source (or translation) holds `text` exactly, in book order. */
      searchText(text: string, side: "source" | "target"): Found[] {
        return search[side].all(bookId, text).map((r) => ({ id: Number(r.id), chapterId: Number(r.chapter_id), chapterTitle: String(r.title), text: String(r.text) }))
      },

      close(): void {
        db.close()
      },
    }
  } catch (e) {
    db.close()
    throw e
  }
}
