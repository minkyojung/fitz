// What the app keeps of the conversations with Claude, in the book's database: the list (`agent_conversation`) and
// each turn's end (`agent_turn`). What was said is in Claude Code's own file, not here. A turn's end is kept here
// because that file does not hold it (docs/assistant.md §5). These tables are the prototype's (db/schema.sql).
import { DatabaseSync } from "node:sqlite"

export interface ConversationRecord {
  id: string
  /** Claude Code's id for it; null before its first word. */
  sessionId: string | null
  title: string | null
  model: string
  effort: string
}

export type Records = ReturnType<typeof openRecords>

/** A connection of its own: these are not changes to the book, and do not go through the command layer. */
export function openRecords(path: string) {
  const db = new DatabaseSync(path)
  db.exec("PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000")
  const get = db.prepare("SELECT id, session_id, title, model, effort FROM agent_conversation WHERE id = ?")
  const create = db.prepare("INSERT OR IGNORE INTO agent_conversation(id, model, effort) VALUES (?, ?, ?)")
  const setSession = db.prepare("UPDATE agent_conversation SET session_id = ?, used_at = datetime('now') WHERE id = ?")
  const addTurn = db.prepare("INSERT OR REPLACE INTO agent_turn(session_id, user_uuid, reason, is_error, ms, cost) VALUES (?, ?, ?, ?, ?, ?)")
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
    addTurn(turn: { sessionId: string; userUuid: string; reason: string; isError: boolean; ms: number | null; cost: number | null }): void {
      addTurn.run(turn.sessionId, turn.userUuid, turn.reason, turn.isError ? 1 : 0, turn.ms, turn.cost)
    },
    close(): void {
      db.close()
    },
  }
}
