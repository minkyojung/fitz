// The wiki's inbox (docs/wiki-inbox.md; migrate.ts, version 9): what is to tell readers, gathered while translating,
// before it is in the wiki. The translator's notes on words of the source — not memos, which are how to put the words —
// and the facts and sources Claude found, each kept once. Left out, one is dropped, never taken away (docs/states.md).
// Taking one into the wiki is docs/wiki-inbox.md §3.
import { createHash } from "node:crypto"
import type { DatabaseSync } from "node:sqlite"
import { isDeepStrictEqual } from "node:util"

import { z } from "zod"

import type { Anchor } from "../shared/anchor.ts"
import { FoundFact, FoundSource, TakeInto, type Evidence, type FoundEvidence } from "../shared/wiki.ts"
import { RequestError } from "./book.ts"
import { type Command, type Done, type Row, getSegment, sent } from "./command-kit.ts"
import { Place, StoredAnchor, anchorIn } from "./notes.ts"
import { WIKI, factOf } from "./wiki.ts"

const Line = z.string().trim().max(2000)
const NewNote = z.strictObject({ segmentId: z.int(), at: Place, body: Line })
/** Where a finding is: a paragraph, or a chapter as a whole — one of them. */
const Where = { segmentId: z.int().nullable(), chapterId: z.int().nullable(), parentId: z.int().nullable() }
const NewFinding = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("fact"), ...Where, payload: FoundFact }),
  z.strictObject({ kind: z.literal("source"), ...Where, payload: FoundSource }),
])
/** As logged: done again, or brought back by taking back its taking away — the row as it was. */
const LoggedItem = z.strictObject({
  id: z.int(), kind: z.enum(["note", "fact", "source"]), chapterId: z.int().nullable(), segmentId: z.int().nullable(), anchor: StoredAnchor.nullable(),
  version: z.int().nullable(), body: z.string(), payload: z.string().nullable(), parentId: z.int().nullable(), findingKey: z.string().nullable(),
  state: z.enum(["open", "done", "canceled"]), resolution: z.enum(["taken", "merged", "dropped", "duplicate"]).nullable(), closedAt: z.string().nullable(),
  factId: z.int().nullable(), createdAt: z.string(),
})
type Logged = z.infer<typeof LoggedItem>
/** `closedAt` only as logged: done again, it is left out when it first was. */
const Drop = z.strictObject({ id: z.int(), resolution: z.enum(["dropped", "duplicate"]), closedAt: z.string().optional() })
const ItemId = z.strictObject({ id: z.int() })
const Take = z.strictObject({ id: z.int(), into: TakeInto })
/** A change to the wiki a taking made, as logged: one of the wiki's own commands, done again as it is. */
const WikiCommand = z.enum(["addEntry", "deleteEntry", "addSource", "deleteSource", "addFact", "setFact", "deleteFact"])
const Step = z.strictObject({ name: WikiCommand, params: z.unknown(), segmentIds: z.array(z.int()) })
type Step = z.infer<typeof Step>
const LoggedTake = z.strictObject({ id: z.int(), resolution: z.enum(["taken", "merged"]), factId: z.int(), closedAt: z.string(), steps: z.array(Step) })
type LoggedTake = z.infer<typeof LoggedTake>
/** The way back from a taking: its steps' ways back, last first; and the taking, to do it again. */
const Untake = z.strictObject({ id: z.int(), undo: z.array(z.strictObject({ name: WikiCommand, params: z.unknown() })), take: LoggedTake })

const timeNow = (db: DatabaseSync) => String(db.prepare("SELECT datetime('now') now").get()?.now)
/** A number nothing in the inbox has or had, as far as the log goes: one taken away is brought back under its own. */
const nextId = (db: DatabaseSync) =>
  1 + Number(db.prepare("SELECT max(id) id FROM (SELECT max(id) id FROM wiki_inbox UNION ALL SELECT max(json_extract(params, '$.id')) FROM ops WHERE name IN ('addInboxNote', 'addInboxFinding', 'unaddInbox'))").get()?.id ?? 0)
const getItem = (db: DatabaseSync, id: number): Row => {
  const row = db.prepare("SELECT * FROM wiki_inbox WHERE id = ?").get(id)
  if (!row) throw new RequestError(404, `${id} is not in the wiki's inbox`)
  return row
}
const columns = (anchor: Anchor | null) => (anchor ? [anchor.exact, anchor.prefix, anchor.suffix, anchor.start, anchor.end] : [null, null, null, null, null])
const loggedOf = (row: Row): Logged => LoggedItem.parse({
  id: row.id, kind: row.kind, chapterId: row.chapter_id, segmentId: row.segment_id,
  anchor: row.src_exact === null ? null : { exact: row.src_exact, prefix: row.src_prefix ?? "", suffix: row.src_suffix ?? "", start: row.src_start, end: row.src_end },
  version: row.version, body: row.body, payload: row.payload, parentId: row.parent_id, findingKey: row.finding_key,
  state: row.state, resolution: row.resolution, closedAt: row.closed_at, factId: row.fact_id, createdAt: row.created_at,
})

/** What a finding is, as a key: the same fact (its sentence, its blanks aside, and its evidence) or the same source for a
 *  fact (the fact, the source, the words) is found once, wherever and however often it is looked for. */
const keyOf = (finding: z.infer<typeof NewFinding>) => {
  const plain = (text: string) => text.normalize("NFC").replace(/\s+/g, " ").trim()
  const what = finding.kind === "fact" ? ["fact", plain(finding.payload.text), finding.payload.evidence] : ["source", finding.payload.factId, finding.payload.sourceId, plain(finding.payload.quote)]
  return createHash("sha256").update(JSON.stringify(what)).digest("hex")
}

/** Put a row in, as it is given. */
function insert(db: DatabaseSync, item: Logged) {
  db.prepare(
    `INSERT INTO wiki_inbox(id, kind, chapter_id, segment_id, src_exact, src_prefix, src_suffix, src_start, src_end, version, body, payload, parent_id, finding_key, state, resolution, closed_at, fact_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(item.id, item.kind, item.chapterId, item.segmentId, ...columns(item.anchor), item.version, item.body, item.payload, item.parentId, item.findingKey, item.state, item.resolution, item.closedAt, item.factId, item.createdAt)
  return { result: { id: item.id }, forward: item, inverse: { name: "unaddInbox", params: { id: item.id } }, segmentIds: item.segmentId === null ? [] : [item.segmentId] }
}
const isLogged = (params: unknown) => typeof params === "object" && params !== null && "id" in params

/** Taken: into the fact it became or was merged into. */
const close = (db: DatabaseSync, take: LoggedTake) =>
  db.prepare("UPDATE wiki_inbox SET state = 'done', resolution = ?, closed_at = ?, fact_id = ? WHERE id = ?").run(take.resolution, take.closedAt, take.factId, take.id)
/** A taking done, logged as the wiki's changes it made; taken back by their ways back, last first. */
const taken = (take: LoggedTake, undo: { name: string; params: unknown }[]): Done => ({
  result: { id: take.id, factId: take.factId },
  forward: take,
  inverse: { name: "untakeInbox", params: { id: take.id, undo, take } },
  segmentIds: [...new Set(take.steps.flatMap((step) => step.segmentIds))],
})

export const WIKI_INBOX: Record<string, Command> = {
  /** The translator's note: some words of a paragraph's source, as the page sees it, and a line that may be blank. */
  addInboxNote(db, params) {
    if (isLogged(params)) return insert(db, sent(LoggedItem, "addInboxNote", params))
    const p = sent(NewNote, "addInboxNote", params)
    const anchor = anchorIn(db, p.segmentId, "source", p.at, "a note for readers")
    const version = Number(getSegment(db, p.segmentId).version)
    return insert(db, {
      id: nextId(db), kind: "note", chapterId: null, segmentId: p.segmentId, anchor, version, body: p.body, payload: null, parentId: null, findingKey: null,
      state: "open", resolution: null, closedAt: null, factId: null, createdAt: timeNow(db),
    })
  },

  /** What Claude found: a fact, or a source for a fact, of a paragraph or of a chapter, maybe looked for from something
   *  in the inbox. Found once: what is there already, left out or not, is given back and nothing is added. */
  addInboxFinding(db, params) {
    if (isLogged(params)) return insert(db, sent(LoggedItem, "addInboxFinding", params))
    const p = sent(NewFinding, "addInboxFinding", params)
    if ((p.segmentId === null) === (p.chapterId === null)) throw new RequestError(400, "addInboxFinding: a finding is of a paragraph or of a chapter, one of them")
    if (p.segmentId === null && !db.prepare("SELECT 1 FROM chapter WHERE id = ?").get(p.chapterId)) throw new RequestError(404, `chapter ${p.chapterId} not found`)
    const version = p.segmentId === null ? null : Number(getSegment(db, p.segmentId).version)
    if (p.parentId !== null) getItem(db, p.parentId)
    const findingKey = keyOf(p)
    const there = db.prepare("SELECT id FROM wiki_inbox WHERE finding_key = ?").get(findingKey)
    if (there) return { result: { id: Number(there.id) }, unchanged: true }
    return insert(db, {
      id: nextId(db), kind: p.kind, chapterId: p.chapterId, segmentId: p.segmentId, anchor: null, version, body: "", payload: JSON.stringify(p.payload), parentId: p.parentId, findingKey,
      state: "open", resolution: null, closedAt: null, factId: null, createdAt: timeNow(db),
    })
  },

  /** The way back from adding one, and only that: one left out is dropped, never taken away. */
  unaddInbox(db, params) {
    const p = sent(ItemId, "unaddInbox", params)
    const cur = getItem(db, p.id)
    if (db.prepare("SELECT 1 FROM wiki_inbox WHERE parent_id = ?").get(p.id)) throw new RequestError(409, `Claude found something from ${p.id} in the wiki's inbox`)
    db.prepare("DELETE FROM wiki_inbox WHERE id = ?").run(p.id)
    const was = loggedOf(cur)
    return { result: null, forward: { id: p.id }, inverse: { name: was.kind === "note" ? "addInboxNote" : "addInboxFinding", params: was }, segmentIds: was.segmentId === null ? [] : [was.segmentId] }
  },

  /** Take what is waiting into the wiki (docs/wiki-inbox.md §3), as one change: into a fact the wiki has, its evidence
   *  added (merged); or as a new fact — about an entry the wiki has, or about a new one — (taken). What it rests on is the
   *  words chosen, or what Claude found them in; a source goes into its own fact. The wiki's own commands make the
   *  changes, its rules and all: a quote that is not once in its paragraph is refused, and nothing is taken. */
  takeInbox(db, params) {
    const steps: Step[] = []
    const undo: { name: string; params: unknown }[] = []
    const run = (name: Step["name"], params: unknown) => {
      const done = WIKI[name]!(db, params)
      if ("unchanged" in done) return null
      steps.push({ name, params: done.forward, segmentIds: done.segmentIds })
      undo.unshift(done.inverse)
      return done.result as { id: number }
    }
    const waiting = (id: number) => {
      const item = getItem(db, id)
      if (item.state !== "open") throw new RequestError(400, `takeInbox: ${id} is ${item.state === "done" ? "taken into the wiki" : "left out"} already`)
      return item
    }

    if (typeof params === "object" && params !== null && "steps" in params) {
      const p = sent(LoggedTake, "takeInbox", params)
      waiting(p.id)
      for (const step of p.steps) run(step.name, step.params)
      close(db, p)
      return taken(p, undo)
    }

    const p = sent(Take, "takeInbox", params)
    const item = waiting(p.id)
    const payload = item.payload === null ? null : (JSON.parse(String(item.payload)) as unknown)
    const fact = item.kind === "fact" ? FoundFact.parse(payload) : null
    const source = item.kind === "source" ? FoundSource.parse(payload) : null
    const into = p.into
    if (source && (into.to !== "fact" || into.factId !== source.factId)) throw new RequestError(400, `takeInbox: a source goes into its own fact, ${source.factId}`)
    /** What a fact can rest on: a page of the web Claude read is the wiki's source at its address — made one, in the same
     *  change, if the wiki has none. */
    const rests = (found: FoundEvidence[]): Evidence[] =>
      found.map((e) => {
        if (e.kind !== "web") return e
        const there = db.prepare("SELECT id FROM wiki_source WHERE url = ?").get(e.page.url)
        return { kind: "source", sourceId: there ? Number(there.id) : run("addSource", e.page)!.id, quote: e.quote }
      })
    const evidence: Evidence[] = fact ? rests(fact.evidence)
      : source ? [{ kind: "source", sourceId: source.sourceId, quote: source.quote }]
      : [{ kind: "book", segmentId: Number(item.segment_id), quote: String(item.src_exact) }]

    let factId: number
    if (into.to === "fact") {
      const was = factOf(db, into.factId)
      const more = evidence.filter((e) => !was.evidence.some((there) => isDeepStrictEqual(there, e)))
      const tags = source?.tag && !was.tags.includes(source.tag) ? [...was.tags, source.tag] : was.tags
      run("setFact", { id: into.factId, evidence: [...was.evidence, ...more], tags })
      factId = into.factId
    } else {
      const written = into.fact ?? (fact ? { text: fact.text, date: fact.date ?? null, tags: fact.tags } : null)
      if (!written) throw new RequestError(400, "takeInbox: a note becomes a fact in a sentence of the translator's")
      const entryId = into.to === "entry" ? into.entryId : run("addEntry", into.entry)!.id
      factId = run("addFact", { ...written, entryIds: [...new Set([entryId, ...(fact?.entryIds ?? [])])], evidence })!.id
    }
    const take: LoggedTake = { id: p.id, resolution: into.to === "fact" ? "merged" : "taken", factId, closedAt: timeNow(db), steps }
    close(db, take)
    return taken(take, undo)
  },

  /** The way back from a taking, and only that: the wiki as it was, and the item waiting again. */
  untakeInbox(db, params) {
    const p = sent(Untake, "untakeInbox", params)
    if (getItem(db, p.id).state !== "done") throw new RequestError(400, `untakeInbox: ${p.id} is not taken`)
    for (const step of p.undo) WIKI[step.name]!(db, step.params)
    db.prepare("UPDATE wiki_inbox SET state = 'open', resolution = NULL, closed_at = NULL, fact_id = NULL WHERE id = ?").run(p.id)
    return { result: { id: p.id }, forward: p, inverse: { name: "takeInbox", params: p.take }, segmentIds: [...new Set(p.take.steps.flatMap((step) => step.segmentIds))] }
  },

  /** Leave out what is waiting: dropped, or the same as what the wiki has already. */
  dropInbox(db, params) {
    const p = sent(Drop, "dropInbox", params)
    const cur = getItem(db, p.id)
    if (cur.state !== "open") throw new RequestError(400, `dropInbox: ${p.id} is ${cur.state === "done" ? "taken into the wiki" : "left out"} already`)
    const closedAt = p.closedAt ?? timeNow(db)
    db.prepare("UPDATE wiki_inbox SET state = 'canceled', resolution = ?, closed_at = ? WHERE id = ?").run(p.resolution, closedAt, p.id)
    return { result: { id: p.id }, forward: { id: p.id, resolution: p.resolution, closedAt }, inverse: { name: "reopenInbox", params: { id: p.id } }, segmentIds: [] }
  },

  /** Put back what was left out. What was taken into the wiki goes back only by taking back its taking (⌘Z): what it
   *  made of the wiki may have been changed since, and is the wiki's now. */
  reopenInbox(db, params) {
    const p = sent(ItemId, "reopenInbox", params)
    const cur = getItem(db, p.id)
    if (cur.state !== "canceled") throw new RequestError(400, `reopenInbox: ${p.id} is ${cur.state === "open" ? "waiting" : "taken into the wiki"}`)
    db.prepare("UPDATE wiki_inbox SET state = 'open', resolution = NULL, closed_at = NULL WHERE id = ?").run(p.id)
    return { result: { id: p.id }, forward: { id: p.id }, inverse: { name: "dropInbox", params: { id: p.id, resolution: String(cur.resolution), closedAt: String(cur.closed_at) } }, segmentIds: [] }
  },
}
