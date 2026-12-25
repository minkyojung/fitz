// Writing to a book. Every write is one command, run in a transaction and logged to `ops` with its inverse, so it
// can be taken back and done again — by whoever made it, and never over a later change to the same thing.
// The rules and the log's shape are the prototype's (docs/data-contract.md §3, §5); what is new here is the floor:
// changes logged before this app (ops.id ≤ meta.undo_floor) are history only.
import { existsSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"
import { isDeepStrictEqual } from "node:util"

import { z } from "zod"

import type { BookChange } from "../shared/live-protocol.ts"
import { Doc, SEGMENT_KINDS, SEGMENT_STATUSES, type Change, type Side } from "../shared/protocol.ts"
import { RequestError } from "./book.ts"
import { docText } from "../shared/doc.ts"
import { type Command, type Done, type Row, segmentOut, sent, textDoc } from "./command-kit.ts"
import { CYCLES } from "./cycles.ts"
import { GLOSSARY } from "./glossary.ts"
import { LATEST } from "./migrate.ts"
import { MEMOS } from "./memos.ts"
import { NOTES } from "./notes.ts"
import { STRUCTURE } from "./structure.ts"
import { WIKI } from "./wiki.ts"
import { WIKI_INBOX } from "./wiki-inbox.ts"
import { POLICY } from "./policy.ts"

/** Who made a change: known by the door it came in through — the page's requests are the translator's, Claude's tools the agent's. */
export interface By {
  actor: "translator" | "agent"
  /** Claude's change carries the id of the tool call that made it. */
  toolUseId?: string
  /** And the conversation it was made in, with the model that conversation ran at then (docs/records.md §3.1). */
  conversationId?: string
  model?: string
}
export const TRANSLATOR: By = Object.freeze({ actor: "translator" })

const UpdateSegment = z.strictObject({
  id: z.int(),
  /** The source as plain text; `doc` wins when both are sent. */
  text: z.string().optional(),
  doc: Doc.optional(),
  kind: z.enum(SEGMENT_KINDS).optional(),
  verified: z.boolean().optional(),
  /** null takes the translation away. */
  targetDoc: Doc.nullable().optional(),
  status: z.enum(SEGMENT_STATUSES).optional(),
  /** The version the writer last saw. Not part of the logged command: redo must not depend on it. */
  expectVersion: z.int().optional(),
})

const COMMANDS: Record<string, Command> = {
  updateSegment(db, params) {
    const p = sent(UpdateSegment, "updateSegment", params)
    const cur = db.prepare("SELECT * FROM segment WHERE id = ?").get(p.id)
    if (!cur) throw new RequestError(404, `paragraph ${p.id} not found`)
    // the translator and Claude both write: neither overwrites what the other wrote unseen
    if (p.expectVersion !== undefined && p.expectVersion !== cur.version) throw new RequestError(409, `paragraph ${p.id} changed since it was read`)
    if (p.doc && p.doc.content.length !== 1) throw new RequestError(400, "updateSegment: the source must be a single paragraph")

    const curDoc = JSON.parse(String(cur.source_doc)) as Doc
    const curTarget = cur.target_doc === null ? null : (JSON.parse(String(cur.target_doc)) as Doc)
    // what is sent the same as what is there is kept as it is stored: the same text keeps its marks
    const nextDoc = p.doc !== undefined ? (isDeepStrictEqual(p.doc, curDoc) ? curDoc : p.doc) : p.text !== undefined && p.text !== cur.source_text ? textDoc(p.text) : curDoc
    if ((p.doc !== undefined || p.text !== undefined) && !docText(nextDoc).trim()) throw new RequestError(400, `updateSegment: a paragraph's source cannot be empty (merge it instead)`)
    const nextTarget = p.targetDoc === undefined || isDeepStrictEqual(p.targetDoc, curTarget) ? curTarget : p.targetDoc
    const nextTargetText = nextTarget ? docText(nextTarget) : null
    let nextStatus = p.status ?? String(cur.status)
    if (p.targetDoc !== undefined && p.status === undefined) {
      // a first translation moves untranslated → draft; clearing it moves back
      if (nextTargetText?.trim() && cur.status === "untranslated") nextStatus = "draft"
      if (!nextTargetText?.trim()) nextStatus = "untranslated"
    }
    const nextKind = p.kind ?? String(cur.kind)
    const nextVerified = p.verified ?? cur.verified === 1

    const unchanged = nextDoc === curDoc && nextTarget === curTarget && nextStatus === cur.status && nextKind === cur.kind && nextVerified === (cur.verified === 1)
    if (unchanged) return { result: segmentOut(db, p.id), unchanged: true }

    // the translation that is replaced is kept, with the version the paragraph had with it — "none" too, where a first
    // translation is written: a version then finds the translation of its time (docs/records.md §3.4)
    if (nextTarget !== curTarget) db.prepare("INSERT INTO segment_version(segment_id, target_doc, version) VALUES (?, ?, ?)").run(p.id, cur.target_doc as string | null, Number(cur.version))
    // one UPDATE: the trigger gives the paragraph its new version (data contract §3)
    db.prepare(
      `UPDATE segment SET source_text = ?, source_doc = ?, kind = ?, verified = ?, target_doc = ?, target_text = ?, status = ?,
                          updated_at = datetime('now') WHERE id = ?`,
    ).run(
      docText(nextDoc), nextDoc === curDoc ? String(cur.source_doc) : JSON.stringify(nextDoc), nextKind, nextVerified ? 1 : 0,
      // no translation is NULL, never the text "null": the chapter's count of translated paragraphs reads it
      nextTarget === curTarget ? (cur.target_doc as string | null) : nextTarget === null ? null : JSON.stringify(nextTarget), nextTargetText, nextStatus, p.id,
    )
    return {
      result: segmentOut(db, p.id),
      forward: { id: p.id, doc: nextDoc, text: docText(nextDoc), kind: nextKind, verified: nextVerified, targetDoc: nextTarget, status: nextStatus },
      inverse: {
        name: "updateSegment",
        params: { id: p.id, doc: curDoc, text: cur.source_text, kind: cur.kind, verified: cur.verified === 1, targetDoc: curTarget, status: cur.status },
      },
      segmentIds: [p.id],
    }
  },
  ...STRUCTURE,
  ...GLOSSARY,
  ...NOTES,
  ...MEMOS,
  ...WIKI,
  ...CYCLES,
  ...WIKI_INBOX,
  ...POLICY,
}

/** A field of a logged change's command. */
const paramOf = (row: Row, name: string) => String((JSON.parse(String(row.params)) as Record<string, unknown>)[name])

/** A change to the wiki a taking from the wiki's inbox made (wiki-inbox.ts). */
type TakeStep = { name: string; params: unknown; segmentIds: number[] }

/** What a logged change touched, as keys two changes can share. A later change to the same key stands in the way of undo. */
function touches(row: Row): string[] {
  const segmentIds = JSON.parse(String(row.segment_ids)) as number[]
  switch (row.name) {
    case "updateSegment":
      return segmentIds.map((id) => `seg:${id}`)
    case "splitSegment":
    case "unsplit":
    case "mergeWithNext":
    case "unmerge":
    case "insertSegment":
    case "deleteSegment":
      // and where a paragraph's evidence for the wiki is: a fact quoting it and a change of what paragraphs there are
      // cannot be taken back past each other
      return segmentIds.flatMap((id) => [`seg:${id}`, `struct:${id}`])
    case "setGlossaryTerm":
    case "removeGlossaryWord":
      // the same word under another case is the same term: there is only ever one of them
      return [`term:${paramOf(row, "term").toLowerCase()}`]
    case "addNote":
    case "setNote":
    case "deleteNote":
      // a note is changed on its own: neither its paragraph nor another note of it stands in the way
      return [`note:${paramOf(row, "id")}`]
    case "setNoteAnchor":
      return [`note:${paramOf(row, "noteId")}`]
    case "addMemo":
    case "setMemo":
    case "deleteMemo":
      // a memo is changed on its own, as a note is
      return [`memo:${paramOf(row, "id")}`]
    case "addEntry":
    case "setEntry":
    case "deleteEntry": {
      // and the glossary's terms it names: a term changed later stands in the way of taking its naming back
      const terms = (JSON.parse(String(row.params)) as { terms?: string[] }).terms ?? []
      return [`entry:${paramOf(row, "id")}`, ...terms.map((term) => `term:${term.toLowerCase()}`)]
    }
    case "addSource":
    case "deleteSource":
      return [`source:${paramOf(row, "id")}`]
    case "addFact":
    case "setFact":
    case "deleteFact":
      // not the paragraphs it quotes, whose words may change without it: only what paragraphs there are
      return [`fact:${paramOf(row, "id")}`, ...segmentIds.map((id) => `struct:${id}`)]
    case "setSchedule":
      // the schedule is one thing: a later change to any of it stands in the way
      return ["schedule"]
    case "setAiRules":
      // and so are the AI rules
      return ["ai_rules"]
    case "addWorkItem":
    case "unaddWorkItem":
    case "setWorkItem":
    case "dropWorkItem":
    case "finishWorkItem":
    case "reopenWorkItem":
      // a work item is changed on its own: what the others take in is read, never kept
      return [`work:${paramOf(row, "id")}`]
    case "addInboxNote":
    case "unaddInbox":
    case "dropInbox":
    case "reopenInbox":
      // what is in the wiki's inbox is changed on its own, as a memo is
      return [`inbox:${paramOf(row, "id")}`]
    case "takeInbox":
    case "untakeInbox": {
      // a taking is the changes it made to the wiki, and the inbox's: whatever those touch
      const p = JSON.parse(String(row.params)) as { id: number; steps?: TakeStep[]; take?: { steps: TakeStep[] } }
      const steps = p.steps ?? p.take?.steps ?? []
      return [`inbox:${p.id}`, ...steps.flatMap((step) => touches({ name: step.name, params: JSON.stringify(step.params), segment_ids: JSON.stringify(step.segmentIds) }))]
    }
    case "addInboxFinding": {
      // and what Claude found from something there stands in the way of taking that back
      const parentId = (JSON.parse(String(row.params)) as { parentId?: number | null }).parentId
      return [`inbox:${paramOf(row, "id")}`, ...(parentId == null ? [] : [`inbox:${parentId}`])]
    }
    default:
      // never guessed: a command added here says what it touches
      throw new Error(`what ${String(row.name)} touches is not known`)
  }
}

const summary = (row: Row): Change => ({
  id: Number(row.id),
  name: String(row.name),
  segmentIds: JSON.parse(String(row.segment_ids)) as number[],
  actor: row.actor === "agent" ? "agent" : "translator",
})

export type Writer = ReturnType<typeof openWriter>

/** The book opened for writing. Only a book at this app's version, in WAL, with its undo floor (migrate.ts makes it so). */
export function openWriter(path: string) {
  if (!existsSync(path)) throw new Error(`no book database at ${path}`)
  const db = new DatabaseSync(path)
  let revision = 0
  try {
    db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000")
    const version = Number(Object.values(db.prepare("PRAGMA user_version").get() ?? {})[0])
    if (version !== LATEST) throw new Error(`${path} is at book version ${version}, and this app writes version ${LATEST}`)
    const journal = Object.values(db.prepare("PRAGMA journal_mode = WAL").get() ?? {})[0]
    if (journal !== "wal") throw new Error(`${path} could not be put in WAL mode (it is ${journal})`)
    const floorRow = db.prepare("SELECT value FROM meta WHERE key = 'undo_floor'").get()
    const floor = Number(floorRow?.value)
    if (!floorRow || !Number.isInteger(floor) || floor < 0) throw new Error(`${path} has no undo floor`)

    const inTransaction = <T>(fn: () => T): T => {
      db.exec("BEGIN IMMEDIATE")
      try {
        const out = fn()
        db.exec("COMMIT")
        return out
      } catch (e) {
        db.exec("ROLLBACK")
        throw e
      }
    }
    const run = (name: string, params: unknown): Done => {
      const command = Object.hasOwn(COMMANDS, name) ? COMMANDS[name] : undefined
      if (!command) throw new RequestError(404, `unknown command ${name}`)
      return command(db, params)
    }
    // Whoever follows the book hears of every change once it is committed. Every change goes through execute, undo or
    // redo, so none is missed. A watcher that fails undoes nothing and silences nobody.
    const watchers = new Set<(change: BookChange) => void>()
    const announce = (change: BookChange) => {
      revision++
      for (const heard of watchers) {
        try {
          heard(change)
        } catch (e) {
          console.error("a watcher of the book failed:", e)
        }
      }
    }
    const touch = () => db.prepare("INSERT OR REPLACE INTO meta(key, value) VALUES ('last_edit_at', datetime('now'))").run()

    /** Refuse (409, saying who changed what) if a change logged after `row`, still standing, touched something `row` touched. */
    const refuseOverLater = (row: Row, together?: Set<number>) => {
      const mine = new Set(touches(row))
      for (const later of db.prepare("SELECT * FROM ops WHERE id > ? AND undone = 0 ORDER BY id").all(Number(row.id))) {
        // one taken back in the same step does not stand in the way
        if (together?.has(Number(later.id))) continue
        const key = touches(later).find((k) => mine.has(k))
        if (!key) continue
        const what = key.startsWith("seg:") ? `¶${key.slice(4)}` : key.startsWith("term:") ? `the glossary term “${paramOf(later, "term")}”` : "the note"
        throw new RequestError(409, `${later.actor === "agent" ? "Claude" : "You"} changed ${what} after this`)
      }
    }
    /** Undo (`to` 1) or redo (`to` 0) `by`'s change: the last standing, or the one taken back last. Never one at or below the floor. */
    const step = (by: By, to: 0 | 1): Change | null => {
      const change = inTransaction(() => {
        const row = db.prepare(`SELECT * FROM ops WHERE undone = ? AND actor = ? AND id > ? ORDER BY id ${to === 1 ? "DESC" : "ASC"} LIMIT 1`).get(1 - to, by.actor, floor)
        if (!row) return null
        refuseOverLater(row)
        if (to === 1) run(String(row.inverse_name), JSON.parse(String(row.inverse_params)))
        else run(String(row.name), JSON.parse(String(row.params)))
        db.prepare("UPDATE ops SET undone = ? WHERE id = ?").run(to, Number(row.id))
        touch()
        return summary(row)
      })
      if (change) announce({ opId: change.id, name: change.name, segmentIds: change.segmentIds, kind: to === 1 ? "undo" : "redo", actor: change.actor })
      return change
    }

    return {
      /** Run a command as a new change by `by`: log it, end that writer's redo, mark the book edited. Returns the command's result. */
      execute(name: string, params: unknown, by: By = TRANSLATOR): unknown {
        if (by.actor !== "translator" && by.actor !== "agent") throw new Error(`a change is the translator's or the agent's, not ${String(by.actor)}`)
        let change: BookChange | null = null
        const result = inTransaction(() => {
          const done = run(name, params)
          if ("unchanged" in done) return done.result
          // a new change ends only its own writer's redo — and never removes a row from before this app
          db.prepare("DELETE FROM ops WHERE undone = 1 AND actor = ? AND id > ?").run(by.actor, floor)
          const logged = db.prepare("INSERT INTO ops(name, params, inverse_name, inverse_params, segment_ids, actor, tool_use_id, conversation_id, model) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)")
            .run(name, JSON.stringify(done.forward), done.inverse.name, JSON.stringify(done.inverse.params), JSON.stringify(done.segmentIds), by.actor, by.toolUseId ?? null, by.conversationId ?? null, by.model ?? null)
          touch()
          change = { opId: Number(logged.lastInsertRowid), name, segmentIds: done.segmentIds, kind: "do", actor: by.actor }
          return done.result
        })
        if (change) announce(change)
        return result
      },
      /** Take back `by`'s last change still standing. null when there is none. */
      undo: (by: By = TRANSLATOR): Change | null => step(by, 1),
      /** Do again `by`'s change taken back last. null when there is none. */
      redo: (by: By = TRANSLATOR): Change | null => step(by, 0),
      /** Take back Claude's changes made by these tool calls — a conversation's, from a chosen turn on — newest first,
       *  as one step. Or none of them: refused (409) if a change logged after one of them, still standing and not among
       *  them, touched the same thing. Returns the changes taken back. Never one at or below the floor. */
      undoAgent(toolUseIds: string[]): Change[] {
        if (!toolUseIds.length) return []
        const changes = inTransaction(() => {
          const rows = db.prepare(`SELECT * FROM ops WHERE actor = 'agent' AND undone = 0 AND id > ? AND tool_use_id IN (${toolUseIds.map(() => "?").join(",")}) ORDER BY id DESC`).all(floor, ...toolUseIds)
          const together = new Set(rows.map((row) => Number(row.id)))
          for (const row of rows) refuseOverLater(row, together)
          for (const row of rows) {
            run(String(row.inverse_name), JSON.parse(String(row.inverse_params)))
            db.prepare("UPDATE ops SET undone = 1 WHERE id = ?").run(Number(row.id))
          }
          if (rows.length) touch()
          return rows.map(summary)
        })
        for (const change of changes) announce({ opId: change.id, name: change.name, segmentIds: change.segmentIds, kind: "undo", actor: change.actor })
        return changes
      },
      /** The change each of these tool calls made, oldest first, and whether it still stands. A call that changed
       *  nothing has none; nor has one whose change was taken back and then ended by Claude's next change. */
      agentChanges(toolUseIds: string[]): { toolUseId: string; opId: number; segmentIds: number[]; undone: boolean }[] {
        if (!toolUseIds.length) return []
        return db.prepare(`SELECT id, tool_use_id, segment_ids, undone FROM ops WHERE actor = 'agent' AND id > ? AND tool_use_id IN (${toolUseIds.map(() => "?").join(",")}) ORDER BY id`).all(floor, ...toolUseIds)
          .map((row) => ({ toolUseId: String(row.tool_use_id), opId: Number(row.id), segmentIds: JSON.parse(String(row.segment_ids)) as number[], undone: row.undone === 1 }))
      },
      /** Keep what is being typed into one side of a paragraph (one draft per paragraph and side, the latest). Not a
       *  change to the book: nothing is logged, no version moves. */
      saveDraft(segmentId: number, side: Side, doc: Doc, baseVersion: number): void {
        if (!db.prepare("SELECT 1 FROM segment WHERE id = ?").get(segmentId)) throw new RequestError(404, `paragraph ${segmentId} not found`)
        db.prepare("INSERT OR REPLACE INTO draft(segment_id, side, doc, base_version, saved_at) VALUES (?, ?, ?, ?, datetime('now'))").run(segmentId, side, JSON.stringify(doc), baseVersion)
      },
      /** The translator has looked at how a paragraph's source changed when the book moved to another edition. Not a
       *  change to the book: nothing is logged, no version moves. The first look is the one kept. */
      seeSourceChange(segmentId: number): void {
        if (!db.prepare("SELECT 1 FROM segment WHERE id = ?").get(segmentId)) throw new RequestError(404, `paragraph ${segmentId} not found`)
        db.prepare("UPDATE source_before SET seen_at = datetime('now') WHERE segment_id = ? AND seen_at IS NULL").run(segmentId)
      },
      dropDraft(segmentId: number, side: Side): void {
        db.prepare("DELETE FROM draft WHERE segment_id = ? AND side = ?").run(segmentId, side)
      },
      /** Keep the translator's principles in the book (meta.translator_principles); null takes them away, and the app's
       *  own stand again. Not a change to the book's text: nothing is logged, and its last edit stays as it was. */
      setPrinciples(text: string | null): void {
        if (text === null) db.prepare("DELETE FROM meta WHERE key = 'translator_principles'").run()
        else db.prepare("INSERT OR REPLACE INTO meta(key, value) VALUES ('translator_principles', ?)").run(text)
      },
      /** Hear of every change from now on. Returns what stops the hearing. */
      watch(heard: (change: BookChange) => void): () => void {
        watchers.add(heard)
        return () => watchers.delete(heard)
      },
      /** How many changes this writer has made since it was opened: do, undo and redo each count. */
      revision: (): number => revision,
      close(): void {
        db.close()
      },
    }
  } catch (e) {
    db.close()
    throw e
  }
}
