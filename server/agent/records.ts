// What the app keeps of the conversations with Claude, in the book's database: the list (`agent_conversation`) and
// each turn's end (`agent_turn`). What was said is in Claude Code's own file, not here. A turn's end is kept here
// because that file does not hold it (docs/assistant.md §5). These tables are the prototype's (db/schema.sql).
import { DatabaseSync } from "node:sqlite"

import { Checks } from "../../shared/checks.ts"
import type { KeptTurn } from "../../shared/fold.ts"

export interface ConversationRecord {
  id: string
  /** Claude Code's id for it; null before its first word. */
  sessionId: string | null
  title: string | null
  model: string
  effort: string
}

export type Records = ReturnType<typeof openRecords>

/** A turn's verdict as it is kept. One that cannot be read is said to be so: it is not a pass. */
function readChecks(kept: string | null): Checks | null {
  if (kept === null) return null
  try {
    return Checks.parse(JSON.parse(kept))
  } catch {
    return { checked: [], rounds: [], error: "the verdict kept for this turn could not be read" }
  }
}

/** A connection of its own: these are not changes to the book, and do not go through the command layer. */
export function openRecords(path: string) {
  const db = new DatabaseSync(path)
  db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000")
  const get = db.prepare("SELECT id, session_id, title, model, effort FROM agent_conversation WHERE id = ?")
  const create = db.prepare("INSERT OR IGNORE INTO agent_conversation(id, model, effort) VALUES (?, ?, ?)")
  const setSession = db.prepare("UPDATE agent_conversation SET session_id = ?, used_at = datetime('now') WHERE id = ?")
  const setTitle = db.prepare("UPDATE agent_conversation SET title = ? WHERE id = ? AND title IS NULL")
  const choose = db.prepare("UPDATE agent_conversation SET model = ?, effort = ? WHERE id = ?")
  const used = db.prepare("UPDATE agent_conversation SET used_at = datetime('now') WHERE session_id = ?")
  const turns = db.prepare("SELECT user_uuid, reason, is_error, ms, cost, checks FROM agent_turn WHERE session_id = ?")
  // the free conversations something was said in, the one used last first. (The prototype's task conversations —
  // review, typos — were run with other settings and are not opened here.)
  const list = db.prepare("SELECT id, title, used_at FROM agent_conversation WHERE session_id IS NOT NULL AND task IS NULL ORDER BY used_at DESC, rowid DESC")
  const addTurn = db.prepare("INSERT OR REPLACE INTO agent_turn(session_id, user_uuid, reason, is_error, ms, cost, checks) VALUES (?, ?, ?, ?, ?, ?, ?)")
  return {
    conversation(id: string): ConversationRecord | null {
      const r = get.get(id)
      return r ? { id: String(r.id), sessionId: r.session_id === null ? null : String(r.session_id), title: r.title === null ? null : String(r.title), model: String(r.model), effort: String(r.effort) } : null
    },
    /** A new conversation, unless there is one of that id already. */
    create(id: string, model: string, effort: string): void {
      create.run(id, model, effort)
    },
    setSession(id: string, sessionId: string): void {
      setSession.run(sessionId, id)
    },
    /** A turn's end, under the session and the message that began it. */
    addTurn(turn: { sessionId: string; userUuid: string; reason: string; isError: boolean; ms: number | null; cost: number | null; checks: Checks | null }): void {
      addTurn.run(turn.sessionId, turn.userUuid, turn.reason, turn.isError ? 1 : 0, turn.ms, turn.cost, turn.checks && JSON.stringify(turn.checks))
      used.run(turn.sessionId)
    },
    /** The turns' ends kept for a session. */
    turns(sessionId: string): KeptTurn[] {
      return turns.all(sessionId).map((r) => ({ userUuid: String(r.user_uuid), reason: String(r.reason), isError: r.is_error === 1, ms: r.ms === null ? null : Number(r.ms), cost: r.cost === null ? null : Number(r.cost), checks: readChecks(r.checks === null ? null : String(r.checks)) }))
    },
    /** The model and effort the conversation's Claude is run at from now on. */
    choose(id: string, model: string, effort: string): void {
      choose.run(model, effort, id)
    },
    /** Name a conversation that has no name yet. */
    setTitle(id: string, title: string): void {
      setTitle.run(title, id)
    },
    /** The conversations something was said in, the one used last first. `usedAt` is UTC, as SQLite writes it. */
    list(): { id: string; title: string | null; usedAt: string }[] {
      return list.all().map((r) => ({ id: String(r.id), title: r.title === null ? null : String(r.title), usedAt: String(r.used_at) }))
    },
    close(): void {
      db.close()
    },
  }
}
