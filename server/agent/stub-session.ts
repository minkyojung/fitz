// A stand-in for Claude Code that replays a recording (fixtures/*.jsonl): each message sent is answered with the
// recording's next turn — everything up to and including its `result`. For tests of what stands on a session; it
// spends nothing and starts no process.
//
// A write or a use of the web in the recording is asked about as Claude Code asks (the session's `ask`), the replay
// waiting for the answer; a write allowed is made — on the book the session was given, which must be the recording's
// (the fixture book).
// What the recording says next is what was recorded: a test answers as the recording's translator did. So with the end
// of a turn: the session's `stop` is asked where Claude Code asked it, and an answer other than the recorded one is an
// error — what comes next would not have happened.
import { readFileSync } from "node:fs"
import { join } from "node:path"

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk"

import type { ContextUsage, Effort, ModelChoice, PlanUsage } from "../../shared/live-protocol.ts"
import type { ClaudeAccount } from "./auth.ts"
import type { SessionStore } from "./keep.ts"
import type { Session, SessionConfig } from "./session.ts"
import { READ_TOOLS, makeWrite } from "./tools.ts"
import { WEB_TOOLS } from "./web.ts"

/** The uses of tools in a message of Claude's. */
const toolUses = (message: SDKMessage): { id: string; name: string; input: Record<string, unknown> }[] =>
  message.type === "assistant" ? (message.message.content as { type: string }[]).filter((block) => block.type === "tool_use") as never : []

export const recording = (name: string): SDKMessage[] =>
  readFileSync(join(import.meta.dirname, "fixtures", `${name}.jsonl`), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as SDKMessage)

/** What the app sent back when the turn would have ended, as Claude Code passes it on (measured, 2.1.332). */
const isSentBack = (message: SDKMessage): boolean =>
  message.type === "user" && message.isSynthetic === true && JSON.stringify(message.message.content).includes("Stop hook feedback:")
/** A turn that ran to its end: one the translator stopped, or that failed, is not put to the app. */
const ranToItsEnd = (message: SDKMessage): boolean => message.type === "result" && message.terminal_reason === "completed"

/** How much is used, as a stand-in session says it. */
export const STUB_CONTEXT: ContextUsage = { used: 35246, max: 1000000, percent: 3.5246, rows: [{ id: "messages", name: "Messages", tokens: 35246, kind: "used" }, { id: "free_space", name: "Free space", tokens: 964754, kind: "free" }] }
export const STUB_MODELS: ModelChoice[] = [
  { value: "claude-opus-5-5", name: "Opus 5.5", efforts: ["low", "medium", "high", "xhigh", "max"] },
  { value: "claude-haiku-5-5", name: "Haiku 5.5", efforts: ["low", "medium", "high"] },
]
export const STUB_PLAN: PlanUsage = { windows: [{ label: "Current week (all models)", percent: 28, resetsAt: "2026-12-06T23:00:00+00:00" }] }

/** What a test may look at and do to the sessions it stood in for. */
export interface StubSessions {
  open: (config: SessionConfig) => Session
  /** The models, asked while no session runs, as a Claude Code started for that alone says them: as a session does. */
  askModels: () => Promise<ModelChoice[] | null>
  /** Every session opened, with the config it was opened with. */
  opened: { config: SessionConfig; sent: string[]; notes: (string | null)[]; interrupted: number; closed: boolean; usageAsked: number; chosen: { model: string; effort: Effort }[]; die: (error?: Error) => void }[]
}

export function stubSessions(name: string, { pace = 0 }: { pace?: number } = {}): StubSessions {
  const opened: StubSessions["opened"] = []
  return {
    opened,
    askModels: async () => STUB_MODELS,
    open(config) {
      const turns: SDKMessage[][] = []
      for (const message of recording(name)) {
        if (!turns.length || turns.at(-1)!.at(-1)?.type === "result") turns.push([])
        turns.at(-1)!.push(message)
      }
      const queue: (SDKMessage | Error | null)[] = []
      let wake: (() => void) | null = null
      const push = (item: SDKMessage | Error | null) => {
        queue.push(item)
        wake?.()
      }
      const record = { config, sent: [] as string[], notes: [] as (string | null)[], interrupted: 0, closed: false, usageAsked: 0, chosen: [] as { model: string; effort: Effort }[], die: (error?: Error) => push(error ?? null) }
      opened.push(record)
      let turn = 0
      /** The turn being replayed was stopped. */
      let interrupted = false
      /** Ask the app, where Claude Code did, whether the turn may end; the recording says what it answered. */
      const wouldEnd = (sentBack: boolean) => {
        if (!config.stop || interrupted) return
        const answer = config.stop(new AbortController().signal)
        if ((answer !== null) !== sentBack) throw new Error(`the recording ${name} was ${sentBack ? "" : "not "}sent back here`)
      }
      /** The asking under way, if any: stopping the turn withdraws it. */
      let asking: AbortController | null = null
      const useTool = async (use: { id: string; name: string; input: Record<string, unknown> }) => {
        if (READ_TOOLS.includes(use.name)) return
        asking = new AbortController()
        const answer = config.ask ? await config.ask(use.name, use.input, { signal: asking.signal, toolUseID: use.id, requestId: use.id }) : null
        asking = null
        // a use of the web, allowed, was Claude Code's own to make: the recording has what it found
        if (answer?.behavior !== "allow" || WEB_TOOLS.includes(use.name)) return
        makeWrite({ book: config.book, writer: config.writer, wrote: config.wrote, by: config.by, queued: config.queued }, use.name.replace("mcp__fitz__", ""), answer.updatedInput ?? use.input, use.id)
      }
      return {
        messages: (async function* () {
          for (;;) {
            const next = queue.shift()
            if (next === undefined) {
              await new Promise<void>((resolve) => { wake = resolve })
              wake = null
              continue
            }
            if (next === null) return
            if (next instanceof Error) throw next
            if (pace) await new Promise((resolve) => setTimeout(resolve, pace))
            if (isSentBack(next)) wouldEnd(true)
            else if (ranToItsEnd(next)) wouldEnd(false)
            yield next
            for (const use of toolUses(next)) await useTool(use)
          }
        })(),
        send(text: string, uuid?: string) {
          record.sent.push(text)
          // the app is asked for a note to go with it, as Claude Code's UserPromptSubmit hook asks (session.ts); one
          // that cannot be given leaves the message to go without it, as there
          if (config.context) {
            try {
              record.notes.push(config.context(text))
            } catch {
              record.notes.push(null)
            }
          }
          interrupted = false
          const recorded = turns[turn++ % turns.length]!
          // the uuid Claude Code echoes for this message: the one it was sent under, as Claude Code does — in the
          // recording, the one it was recorded under, said again wherever the turn names it
          const echo = recorded.find((m) => m.type === "user" && typeof (m as { message: { content: unknown } }).message.content === "string") as { uuid?: string } | undefined
          const was = echo?.uuid
          const messages = uuid && was ? recorded.map((m) => JSON.parse(JSON.stringify(m).replaceAll(was, uuid)) as SDKMessage) : recorded
          for (const message of messages) push(message)
          return uuid ?? was ?? ""
        },
        async interrupt() {
          record.interrupted++
          interrupted = true
          asking?.abort()
        },
        async close() {
          record.closed = true
          push(null)
        },
        // what Claude Code answers of how much is used, as its answers go (usage.test.ts): made-up figures
        async contextUsage() {
          record.usageAsked++
          return STUB_CONTEXT
        },
        async planUsage() {
          record.usageAsked++
          // as a Claude Code answers that says each model's week, and has none
          return { windows: STUB_PLAN.windows, scoped: [] }
        },
        async models() {
          return STUB_MODELS
        },
        async choose(model: string, effort: Effort) {
          record.chosen.push({ model, effort })
        },
      }
    },
  }
}

/** A stand-in for Claude Code's files: a conversation read back is the recording as the SDK read it back when it was
 *  made (fixtures/*.stored.json) — the whole of it, however much was replayed. Nothing is kept or put back; what was
 *  asked for is noted. */
/** A stand-in for Claude Code's sign-in: signed in or not, as told; signing in makes it so, as the translator going
 *  through Claude Code's own sign-in would. Nothing is run and nothing is opened. */
export function stubAccount({ signedIn = true }: { signedIn?: boolean } = {}): ClaudeAccount & { signIns: number } {
  const account = {
    signIns: 0,
    auth: async () => ({ loggedIn: signedIn, method: signedIn ? "claude.ai" : "none" }),
    signIn: async () => {
      account.signIns++
      signedIn = true
    },
  }
  return account
}

export function stubStore(name: string): SessionStore & { reads: string[]; saved: string[]; restored: string[]; lose: (error: Error | null) => void } {
  const reads: string[] = []
  const saved: string[] = []
  const restored: string[] = []
  let lost: Error | null = null
  return {
    reads,
    saved,
    restored,
    /** Make reading fail with this, as it does when the file is gone; null makes it work again. */
    lose(error) {
      lost = error
    },
    async read(sessionId) {
      reads.push(sessionId)
      if (lost) throw lost
      return JSON.parse(readFileSync(join(import.meta.dirname, "fixtures", `${name}.stored.json`), "utf8")) as unknown[]
    },
    save(sessionId) {
      saved.push(sessionId)
      return true
    },
    restore(sessionId) {
      restored.push(sessionId)
      return false
    },
  }
}
