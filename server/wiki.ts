// The commands on the book's wiki (shared/wiki.ts; migrate.ts, version 6): its entries, the outside sources facts lean
// on, and its facts with their evidence. Each is one command, logged, taken back and done again as every change to the
// book is (commands.ts). A fact is written whole — its sentence, date, tags, entries and evidence together — and what
// the wiki's rules say may never be (shared/rules/wiki.ts, level invalid) is refused: a quote that is not once in its
// paragraph, an entry or a source that is not there. An entry's names are the glossary's terms that point to it.
import type { DatabaseSync } from "node:sqlite"

import { z } from "zod"

import { checkWiki } from "../shared/rules/wiki.ts"
import { ENTRY_KINDS, Evidence, FACT_TAGS, FactDate, Tier, type EntryKind, type WikiFact } from "../shared/wiki.ts"
import { RequestError, evidenceOf } from "./book.ts"
import { type Command, type Row, sent } from "./command-kit.ts"

const Name = z.string().trim().min(1).max(200)
const Summary = z.string().trim().min(1).max(2000)
/** The glossary's terms that name an entry, each as the glossary has it. */
const Terms = z.array(z.string().min(1).max(200)).max(50)
const Kind = z.enum(ENTRY_KINDS)

const AddEntry = z.strictObject({ id: z.int().optional(), kind: Kind, name: Name, summary: Summary.nullable().default(null), terms: Terms.default([]) })
/** `was`: the name the writer last saw. Not part of the logged command. */
const SetEntry = z.strictObject({ id: z.int(), kind: Kind.optional(), name: Name.optional(), summary: Summary.nullable().optional(), terms: Terms.optional(), was: z.string().optional() })
const DeleteEntry = z.strictObject({ id: z.int(), was: z.string().optional() })

const AddSource = z.strictObject({
  id: z.int().optional(),
  tier: Tier,
  title: z.string().trim().min(1).max(500),
  publisher: z.string().trim().min(1).max(500),
  url: z.url({ protocol: /^https?$/ }).max(2000),
  citesThisBook: z.boolean().default(false),
})
const DeleteSource = z.strictObject({ id: z.int() })

const FactText = z.string().trim().min(1).max(2000)
const Tags = z.array(z.enum(FACT_TAGS)).max(FACT_TAGS.length)
const EntryIds = z.array(z.int()).max(50)
const EvidenceList = z.array(Evidence).min(1).max(20)
const AddFact = z.strictObject({
  id: z.int().optional(), text: FactText, date: FactDate.nullable().default(null), tags: Tags.default([]), entryIds: EntryIds.default([]), evidence: EvidenceList,
  /** Only as logged, bringing back a fact taken out: what was taken into it from the wiki's inbox, tied to it again. */
  taken: z.array(z.int()).optional(),
})
/** `was`: the sentence the writer last saw. Not part of the logged command. */
const SetFact = z.strictObject({ id: z.int(), text: FactText.optional(), date: FactDate.nullable().optional(), tags: Tags.optional(), entryIds: EntryIds.optional(), evidence: EvidenceList.optional(), was: z.string().optional() })
const DeleteFact = z.strictObject({ id: z.int(), was: z.string().optional() })

/** A fact as it is written: all of it, the id aside. */
export type Written = { text: string; date: string | null; tags: string[]; entryIds: number[]; evidence: Evidence[] }

/** A number no row of `table` has or had, as far as the log goes: one taken away is brought back under its own. */
const nextId = (db: DatabaseSync, table: string, commands: string[]) =>
  1 + Number(db.prepare(`SELECT max(id) id FROM (SELECT max(id) id FROM ${table} UNION ALL SELECT max(json_extract(params, '$.id')) FROM ops WHERE name IN (${commands.map(() => "?").join(",")}))`).get(...commands)?.id ?? 0)

const rowOf = (db: DatabaseSync, table: string, what: string, id: number): Row => {
  const row = db.prepare(`SELECT * FROM ${table} WHERE id = ?`).get(id)
  if (!row) throw new RequestError(404, `${what} ${id} not found`)
  return row
}
const termsOf = (db: DatabaseSync, entryId: number) => db.prepare("SELECT term FROM glossary WHERE entry_id = ? ORDER BY term").all(entryId).map((r) => String(r.term))

/** Point these glossary terms, and no others, at the entry. A term not in the glossary, or naming another entry, is refused. */
function nameEntry(db: DatabaseSync, entryId: number, terms: string[]) {
  for (const term of terms) {
    const row = db.prepare("SELECT entry_id FROM glossary WHERE term = ?").get(term)
    if (!row) throw new RequestError(400, `“${term}” is not in the glossary: every name is a term of it first`)
    if (row.entry_id !== null && Number(row.entry_id) !== entryId) throw new RequestError(409, `“${term}” names entry ${Number(row.entry_id)} already`)
  }
  db.prepare("UPDATE glossary SET entry_id = NULL WHERE entry_id = ?").run(entryId)
  const name = db.prepare("UPDATE glossary SET entry_id = ? WHERE term = ?")
  for (const term of terms) name.run(entryId, term)
}

export const factOf = (db: DatabaseSync, id: number): Written => {
  const row = rowOf(db, "wiki_fact", "fact", id)
  return {
    text: String(row.text),
    date: row.date === null ? null : String(row.date),
    tags: JSON.parse(String(row.tags)) as string[],
    entryIds: db.prepare("SELECT entry_id FROM wiki_fact_entry WHERE fact_id = ? ORDER BY rowid").all(id).map((r) => Number(r.entry_id)),
    evidence: db.prepare("SELECT * FROM wiki_evidence WHERE fact_id = ? ORDER BY ord").all(id).map(evidenceOf),
  }
}
/** Refuse (400) a fact the wiki's rules say may never be: what it cites or names is not there. */
function refuseInvalid(db: DatabaseSync, id: number, fact: Written) {
  const entries = db.prepare("SELECT id, kind, name FROM wiki_entry").all().map((r) => ({ id: Number(r.id), kind: String(r.kind) as EntryKind, name: String(r.name), names: [] }))
  const sources = db.prepare("SELECT id FROM wiki_source").all().map((r) => ({ id: Number(r.id), tier: 1 as const, title: "", publisher: "", url: "" }))
  const source = db.prepare("SELECT source_text FROM segment WHERE id = ?")
  const wrong = checkWiki(
    { entries, sources, facts: [{ id, text: fact.text, tags: fact.tags as WikiFact["tags"], entryIds: fact.entryIds, evidence: fact.evidence }], inbox: [] },
    { sourceText: (segmentId) => source.get(segmentId)?.source_text as string | undefined },
  ).filter((found) => found.level === "invalid")
  if (wrong.length) throw new RequestError(400, wrong.map((found) => `${found.at}: ${found.says}`).join("; "))
}

/** Write the fact whole, over whatever it was. */
function putFact(db: DatabaseSync, id: number, fact: Written) {
  db.prepare("INSERT INTO wiki_fact(id, text, date, tags) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET text = excluded.text, date = excluded.date, tags = excluded.tags")
    .run(id, fact.text, fact.date, JSON.stringify(fact.tags))
  db.prepare("DELETE FROM wiki_fact_entry WHERE fact_id = ?").run(id)
  db.prepare("DELETE FROM wiki_evidence WHERE fact_id = ?").run(id)
  const about = db.prepare("INSERT INTO wiki_fact_entry(fact_id, entry_id) VALUES (?, ?)")
  for (const entryId of new Set(fact.entryIds)) about.run(id, entryId)
  const put = db.prepare("INSERT INTO wiki_evidence(fact_id, ord, kind, segment_id, source_id, quote, text) VALUES (?, ?, ?, ?, ?, ?, ?)")
  fact.evidence.forEach((e, ord) =>
    put.run(id, ord, e.kind, e.kind === "book" ? e.segmentId : null, e.kind === "source" ? e.sourceId : null, e.kind === "calc" ? null : e.quote, e.kind === "calc" ? e.text : null),
  )
}
/** The paragraphs a fact quotes: what a change to it is about, for whoever follows the book. */
const paragraphsOf = (...facts: Written[]) => [...new Set(facts.flatMap((f) => f.evidence.flatMap((e) => (e.kind === "book" ? [e.segmentId] : []))))]
const factChanged = (id: number) => new RequestError(409, `fact ${id} changed since it was read`)
const entryChanged = (id: number) => new RequestError(409, `entry ${id} changed since it was read`)

export const WIKI: Record<string, Command> = {
  addEntry(db, params) {
    const p = sent(AddEntry, "addEntry", params)
    const id = p.id ?? nextId(db, "wiki_entry", ["addEntry", "deleteEntry"])
    db.prepare("INSERT INTO wiki_entry(id, kind, name, summary) VALUES (?, ?, ?, ?)").run(id, p.kind, p.name, p.summary)
    nameEntry(db, id, p.terms)
    const added = { id, kind: p.kind, name: p.name, summary: p.summary, terms: p.terms }
    return { result: { id }, forward: added, inverse: { name: "deleteEntry", params: { id } }, segmentIds: [] }
  },

  setEntry(db, params) {
    const p = sent(SetEntry, "setEntry", params)
    const cur = rowOf(db, "wiki_entry", "entry", p.id)
    if (p.was !== undefined && p.was !== cur.name) throw entryChanged(p.id)
    const was = { kind: String(cur.kind), name: String(cur.name), summary: cur.summary === null ? null : String(cur.summary), terms: termsOf(db, p.id) }
    const now = { kind: p.kind ?? was.kind, name: p.name ?? was.name, summary: p.summary === undefined ? was.summary : p.summary, terms: p.terms ? [...p.terms].sort() : was.terms }
    if (now.kind === was.kind && now.name === was.name && now.summary === was.summary && now.terms.join("\n") === was.terms.join("\n")) return { result: { id: p.id }, unchanged: true }
    db.prepare("UPDATE wiki_entry SET kind = ?, name = ?, summary = ? WHERE id = ?").run(now.kind, now.name, now.summary, p.id)
    nameEntry(db, p.id, now.terms)
    return { result: { id: p.id }, forward: { id: p.id, ...now }, inverse: { name: "setEntry", params: { id: p.id, ...was } }, segmentIds: [] }
  },

  /** An entry no fact is about, its names let go of. */
  deleteEntry(db, params) {
    const p = sent(DeleteEntry, "deleteEntry", params)
    const cur = rowOf(db, "wiki_entry", "entry", p.id)
    if (p.was !== undefined && p.was !== cur.name) throw entryChanged(p.id)
    const facts = Number(db.prepare("SELECT count(*) n FROM wiki_fact_entry WHERE entry_id = ?").get(p.id)?.n)
    if (facts) throw new RequestError(409, `entry ${p.id} has ${facts === 1 ? "a fact" : `${facts} facts`} about it, and cannot be taken out`)
    const terms = termsOf(db, p.id)
    db.prepare("UPDATE glossary SET entry_id = NULL WHERE entry_id = ?").run(p.id)
    db.prepare("DELETE FROM wiki_entry WHERE id = ?").run(p.id)
    return {
      result: null,
      forward: { id: p.id },
      inverse: { name: "addEntry", params: { id: p.id, kind: String(cur.kind), name: String(cur.name), summary: cur.summary === null ? null : String(cur.summary), terms } },
      segmentIds: [],
    }
  },

  addSource(db, params) {
    const p = sent(AddSource, "addSource", params)
    const id = p.id ?? nextId(db, "wiki_source", ["addSource", "deleteSource"])
    db.prepare("INSERT INTO wiki_source(id, tier, title, publisher, url, cites_this_book) VALUES (?, ?, ?, ?, ?, ?)").run(id, p.tier, p.title, p.publisher, p.url, p.citesThisBook ? 1 : 0)
    return { result: { id }, forward: { ...p, id }, inverse: { name: "deleteSource", params: { id } }, segmentIds: [] }
  },

  /** A source no fact rests on. */
  deleteSource(db, params) {
    const p = sent(DeleteSource, "deleteSource", params)
    const cur = rowOf(db, "wiki_source", "source", p.id)
    const cited = Number(db.prepare("SELECT count(DISTINCT fact_id) n FROM wiki_evidence WHERE source_id = ?").get(p.id)?.n)
    if (cited) throw new RequestError(409, `source ${p.id} is evidence for ${cited === 1 ? "a fact" : `${cited} facts`}, and cannot be taken out`)
    db.prepare("DELETE FROM wiki_source WHERE id = ?").run(p.id)
    return {
      result: null,
      forward: { id: p.id },
      inverse: { name: "addSource", params: { id: p.id, tier: Number(cur.tier), title: String(cur.title), publisher: String(cur.publisher), url: String(cur.url), citesThisBook: cur.cites_this_book === 1 } },
      segmentIds: [],
    }
  },

  addFact(db, params) {
    const p = sent(AddFact, "addFact", params)
    const id = p.id ?? nextId(db, "wiki_fact", ["addFact", "deleteFact"])
    const fact: Written = { text: p.text, date: p.date, tags: p.tags, entryIds: p.entryIds, evidence: p.evidence }
    refuseInvalid(db, id, fact)
    putFact(db, id, fact)
    const tie = db.prepare("UPDATE wiki_inbox SET fact_id = ? WHERE id = ?")
    for (const taken of p.taken ?? []) tie.run(id, taken)
    return { result: { id }, forward: { id, ...fact }, inverse: { name: "deleteFact", params: { id } }, segmentIds: paragraphsOf(fact) }
  },

  setFact(db, params) {
    const p = sent(SetFact, "setFact", params)
    const was = factOf(db, p.id)
    if (p.was !== undefined && p.was !== was.text) throw factChanged(p.id)
    const now: Written = { text: p.text ?? was.text, date: p.date === undefined ? was.date : p.date, tags: p.tags ?? was.tags, entryIds: p.entryIds ?? was.entryIds, evidence: p.evidence ?? was.evidence }
    if (JSON.stringify(now) === JSON.stringify(was)) return { result: { id: p.id }, unchanged: true }
    refuseInvalid(db, p.id, now)
    putFact(db, p.id, now)
    return { result: { id: p.id }, forward: { id: p.id, ...now }, inverse: { name: "setFact", params: { id: p.id, ...was } }, segmentIds: paragraphsOf(was, now) }
  },

  deleteFact(db, params) {
    const p = sent(DeleteFact, "deleteFact", params)
    const was = factOf(db, p.id)
    if (p.was !== undefined && p.was !== was.text) throw factChanged(p.id)
    // what was taken into it from the wiki's inbox stays taken, no longer tied to it; brought back, it is tied again
    const taken = db.prepare("SELECT id FROM wiki_inbox WHERE fact_id = ? ORDER BY id").all(p.id).map((r) => Number(r.id))
    db.prepare("UPDATE wiki_inbox SET fact_id = NULL WHERE fact_id = ?").run(p.id)
    db.prepare("DELETE FROM wiki_fact WHERE id = ?").run(p.id)
    return { result: null, forward: { id: p.id }, inverse: { name: "addFact", params: { id: p.id, ...was, ...(taken.length && { taken }) } }, segmentIds: paragraphsOf(was) }
  },
}
