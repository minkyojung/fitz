// The conversations with Claude, as the server holds them: one Claude Code per conversation, started when something
// is first said and kept between turns. The host folds what Claude Code says into the conversation's state, keeps
// what the app must keep itself (the session id, each turn's end), and passes every message on to whoever watches.
import { applyMessage, emptyConversation, type Conversation } from "../../shared/fold.ts"
import type { BookReader } from "../book.ts"
import type { Records } from "./records.ts"
import { DEFAULTS, openSession as startClaudeCode, type Session, type SessionConfig } from "./session.ts"

/** A conversation as it stands. */
export interface Snapshot {
  convId: string
  state: Conversation
  /** A turn is under way. */
  working: boolean
}

export type HostEvent =
  | ({ type: "snapshot" } & Snapshot)
  /** One message from Claude Code, as it came: the page folds it as the host did. */
  | { type: "message"; convId: string; message: unknown }
  | { type: "error"; convId: string; message: string }

export type AgentHost = ReturnType<typeof createAgentHost>

export function createAgentHost({ book, records, agentDir, openSession = startClaudeCode }: {
  book: BookReader
  records: Records
  /** Claude's working folder. */
  agentDir: string
  /** How a Claude Code is started: the real one, or a stand-in that replays a recording. */
  openSession?: (config: SessionConfig) => Session
}) {
  const conversations = new Map<string, { state: Conversation; session: Session | null }>()
  const watchers = new Set<(event: HostEvent) => void>()
  const say = (event: HostEvent) => {
    for (const heard of watchers) {
      try {
        heard(event)
      } catch (e) {
        console.error("a watcher of the conversations failed:", e)
      }
    }
  }
  const snapshot = (convId: string, state: Conversation): Snapshot => ({ convId, state, working: state.status === "running" })

  /** The conversation, if this run of the server knows it or the book's records do. */
  const find = (convId: string) => {
    const known = conversations.get(convId)
    if (known) return known
    const record = records.conversation(convId)
    if (!record) return null
    // one from before this run: its session id is what the next message goes on with
    const conversation = { state: { ...emptyConversation, sessionId: record.sessionId, model: record.model }, session: null }
    conversations.set(convId, conversation)
    return conversation
  }

  /** Read one Claude Code until it ends: fold, keep, pass on. */
  async function follow(convId: string, session: Session) {
    const conversation = conversations.get(convId)!
    try {
      for await (const message of session.messages) {
        const before = conversation.state
        const state = (conversation.state = applyMessage(before, message))
        if (state.sessionId && state.sessionId !== before.sessionId) records.setSession(convId, state.sessionId)
        const ended = state.items.length > before.items.length ? state.items.at(-1) : undefined
        if (ended?.type === "turn" && state.sessionId && ended.userUuid)
          records.addTurn({ sessionId: state.sessionId, userUuid: ended.userUuid, reason: ended.reason, isError: ended.isError, ms: ended.ms, cost: ended.cost })
        say({ type: "message", convId, message })
      }
    } catch (e) {
      say({ type: "error", convId, message: e instanceof Error ? e.message : String(e) })
    } finally {
      // Claude Code has gone. What was said stays; the next message starts another, going on with the same session.
      if (conversation.session === session) conversation.session = null
      conversation.state = { ...conversation.state, status: "idle", live: null }
      say({ type: "snapshot", ...snapshot(convId, conversation.state) })
    }
  }

  return {
    /** Begin a conversation under the page's id for it — or open it, if there is one already. */
    start(convId: string): Snapshot {
      if (!find(convId)) {
        records.create(convId, DEFAULTS.model, DEFAULTS.effort)
        conversations.set(convId, { state: emptyConversation, session: null })
      }
      return snapshot(convId, find(convId)!.state)
    },
    open(convId: string): Snapshot | null {
      const conversation = find(convId)
      return conversation ? snapshot(convId, conversation.state) : null
    },
    /** Say something to Claude. Claude Code is started if it is not running. */
    send(convId: string, text: string): void {
      const conversation = find(convId)
      if (!conversation) throw new Error(`no conversation ${convId}`)
      if (!conversation.session) {
        const record = records.conversation(convId)
        const session = openSession({ cwd: agentDir, book, model: record?.model ?? DEFAULTS.model, effort: (record?.effort ?? DEFAULTS.effort) as SessionConfig["effort"], resume: conversation.state.sessionId ?? undefined })
        conversation.session = session
        void follow(convId, session)
      }
      conversation.session.send(text)
    },
    /** Stop the turn under way. The conversation stays. */
    async stop(convId: string): Promise<void> {
      await conversations.get(convId)?.session?.interrupt()
    },
    /** Hear of everything from now on. Returns what stops the hearing. */
    watch(heard: (event: HostEvent) => void): () => void {
      watchers.add(heard)
      return () => watchers.delete(heard)
    },
    /** End every Claude Code, and wait for each to have gone: on its way out it still writes to its file. */
    async close(): Promise<void> {
      await Promise.all([...conversations.values()].map((c) => c.session?.close()))
    },
  }
}
