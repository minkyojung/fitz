// Writing to a book. Every write is one command, run in a transaction and logged to `ops` with its inverse, so it
// can be taken back and done again — by whoever made it, and never over a later change to the same thing.
// The rules and the log's shape are the prototype's (docs/data-contract.md §3, §5); what is new here is the floor:
// changes logged before this app (ops.id ≤ meta.undo_floor) are history only.
import { existsSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"

import type { BookChange } from "../shared/live-protocol.ts"
import { Doc, type Change, type Side } from "../shared/protocol.ts"
import { RequestError } from "./book.ts"
import { type Command, type Done, type Row } from "./command-kit.ts"
import { CYCLES } from "./cycles.ts"
import { GLOSSARY } from "./glossary.ts"
import { LATEST } from "./migrate.ts"
import { MEMOS } from "./memos.ts"
import { NOTES } from "./notes.ts"
import { SEGMENTS } from "./segments.ts"
import { STRUCTURE } from "./structure.ts"
import { TRIAGE } from "./triage.ts"
import { WIKI } from "./wiki.ts"
import { WIKI_INBOX } from "./wiki-inbox.ts"
import { POLICY } from "./policy.ts"
import { PROPOSALS } from "./proposals.ts"

/** Who made a change: known by the door it came in through — the page's requests are the translator's, Claude's tools the
 *  agent's, what comes back in the editor's Word file the editor's (docs/proposals.md §5). */
export interface By {
  actor: "translator" | "agent" | "editor"
  /** Claude's change carries the id of the tool call that made it, and so does the translator's answer on that call's
   *  card — taking or turning down what it proposed (docs/proposals.md §4): both are the conversation's, taken back
   *  from it, and not by the translator's own undo. */
  toolUseId?: string
  /** And the conversation it was made in, with the model that conversation ran at then (docs/records.md §3.1). */
  conversationId?: string
  model?: string
}
export const TRANSLATOR: By = Object.freeze({ actor: "translator" })

const COMMANDS: Record<string, Command> = {
  ...SEGMENTS,
  ...STRUCTURE,
  ...GLOSSARY,
  ...NOTES,
  ...MEMOS,
  ...WIKI,
  ...CYCLES,
  ...WIKI_INBOX,
  ...POLICY,
  ...TRIAGE,
  ...PROPOSALS,
}

/** A field of a logged change's command. */
const paramOf = (row: Row, name: string) => String((JSON.parse(String(row.params)) as Record<string, unknown>)[name])

/** A change a taking made: to the wiki, from the wiki's inbox (wiki-inbox.ts); to a translation or a note, from a
 *  proposal (proposals.ts). */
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
    case "keepIssue":
    case "unkeepIssue":
    case "reopenIssue":
      // what is left as it is in Triage is changed on its own: what it is of is read, never kept
      return [`issue:${paramOf(row, "id")}`]
    case "seeSourceChange":
    case "reopenSourceChange":
      // and so is a source change looked at: neither the paragraph's words nor its translation stand in the way
      return [`seen:${paramOf(row, "segmentId")}`]
    case "propose":
    case "unpropose":
    case "rejectProposal":
    case "reopenProposal":
      // a proposal is changed on its own: the text it is for may change under it, which its taking looks at
      return [`proposal:${paramOf(row, "id")}`]
    case "acceptProposal":
    case "unacceptProposal": {
      // a taking is the write it made, and the proposal's: whatever those touch
      const p = JSON.parse(String(row.params)) as { id: number; step: TakeStep }
      return [`proposal:${p.id}`, ...touches({ name: p.step.name, params: JSON.stringify(p.step.params), segment_ids: JSON.stringify(p.step.segmentIds) })]
    }
    default:
      // never guessed: a command added here says what it touches
      throw new Error(`what ${String(row.name)} touches is not known`)
  }
}

/** Whose undo and redo a change is in: the translator's own; or a conversation's — Claude's changes, and the translator's
 *  answers on Claude's cards, each under its tool call — taken back from the conversation (`undoAgent`). The translator's
 *  undo never takes back what Claude wrote, nor what they let it write. */
const STACKS = {
  translator: "actor = 'translator' AND tool_use_id IS NULL",
  conversation: "(actor = 'agent' OR tool_use_id IS NOT NULL)",
  /** The editor's: their own, taken back with what came back from them. */
  editor: "actor = 'editor'",
}
const stackOf = (by: By) => (by.actor === "editor" ? STACKS.editor : by.actor === "translator" && by.toolUseId === undefined ? STACKS.translator : STACKS.conversation)

const summary = (row: Row): Change => ({
  id: Number(row.id),
  name: String(row.name),
  segmentIds: JSON.parse(String(row.segment_ids)) as number[],
  actor: row.actor === "agent" || row.actor === "editor" ? row.actor : "translator",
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
        const what = key.startsWith("seg:") ? `¶${key.slice(4)}` : key.startsWith("term:") ? `the glossary term “${paramOf(later, "term")}”` : key.startsWith("proposal:") ? "the proposal" : "the note"
        throw new RequestError(409, `${later.actor === "agent" ? "Claude" : later.actor === "editor" ? "The editor" : "You"} changed ${what} after this`)
      }
    }
    /** Undo (`to` 1) or redo (`to` 0) `by`'s change: the last standing, or the one taken back last. Never one at or below the floor. */
    const step = (by: By, to: 0 | 1): Change | null => {
      const change = inTransaction(() => {
        const row = db.prepare(`SELECT * FROM ops WHERE undone = ? AND ${stackOf(by)} AND id > ? ORDER BY id ${to === 1 ? "DESC" : "ASC"} LIMIT 1`).get(1 - to, floor)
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
        if (by.actor !== "translator" && by.actor !== "agent" && by.actor !== "editor") throw new Error(`a change is the translator's, the agent's or the editor's, not ${String(by.actor)}`)
        let change: BookChange | null = null
        const result = inTransaction(() => {
          const done = run(name, params)
          if ("unchanged" in done) return done.result
          // a new change ends only its own writer's redo — and never removes a row from before this app
          db.prepare(`DELETE FROM ops WHERE undone = 1 AND ${stackOf(by)} AND id > ?`).run(floor)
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
      /** Take back the changes made by these tool calls — a conversation's, from a chosen turn on: Claude's, and the
       *  translator's answers on their cards — newest first, as one step. Or none of them: refused (409) if a change
       *  logged after one of them, still standing and not among them, touched the same thing. Returns the changes taken
       *  back. Never one at or below the floor. */
      undoAgent(toolUseIds: string[]): Change[] {
        if (!toolUseIds.length) return []
        const changes = inTransaction(() => {
          const rows = db.prepare(`SELECT * FROM ops WHERE undone = 0 AND id > ? AND tool_use_id IN (${toolUseIds.map(() => "?").join(",")}) ORDER BY id DESC`).all(floor, ...toolUseIds)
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
      /** The change to the book each of these tool calls made, oldest first, and whether it still stands: Claude's write,
       *  or the taking of what it proposed. What it proposed, and the turning of that down, write nothing. A call that
       *  changed nothing has none; nor has one whose change was taken back and then ended by the conversation's next. */
      agentChanges(toolUseIds: string[]): { toolUseId: string; opId: number; segmentIds: number[]; undone: boolean }[] {
        if (!toolUseIds.length) return []
        return db.prepare(`SELECT id, tool_use_id, segment_ids, undone FROM ops WHERE id > ? AND name NOT IN ('propose', 'rejectProposal') AND tool_use_id IN (${toolUseIds.map(() => "?").join(",")}) ORDER BY id`).all(floor, ...toolUseIds)
          .map((row) => ({ toolUseId: String(row.tool_use_id), opId: Number(row.id), segmentIds: JSON.parse(String(row.segment_ids)) as number[], undone: row.undone === 1 }))
      },
      /** Keep what is being typed into one side of a paragraph (one draft per paragraph and side, the latest). Not a
       *  change to the book: nothing is logged, no version moves. */
      saveDraft(segmentId: number, side: Side, doc: Doc, baseVersion: number): void {
        if (!db.prepare("SELECT 1 FROM segment WHERE id = ?").get(segmentId)) throw new RequestError(404, `paragraph ${segmentId} not found`)
        db.prepare("INSERT OR REPLACE INTO draft(segment_id, side, doc, base_version, saved_at) VALUES (?, ?, ?, ?, datetime('now'))").run(segmentId, side, JSON.stringify(doc), baseVersion)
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
