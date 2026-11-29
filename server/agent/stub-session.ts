// A stand-in for Claude Code that replays a recording (fixtures/*.jsonl): each message sent is answered with the
// recording's next turn — everything up to and including its `result`. For tests of what stands on a session; it
// spends nothing and starts no process.
//
// A write in the recording is asked about as Claude Code asks (the session's `ask`), the replay waiting for the
// answer; allowed, it is made — on the book the session was given, which must be the recording's (the fixture book).
// What the recording says next is what was recorded: a test answers as the recording's translator did.
import { readFileSync } from "node:fs"
import { join } from "node:path"

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk"

import type { SessionStore } from "./keep.ts"
import type { Session, SessionConfig } from "./session.ts"
import { READ_TOOLS, setTranslation } from "./tools.ts"

/** The uses of tools in a message of Claude's. */
const toolUses = (message: SDKMessage): { id: string; name: string; input: Record<string, unknown> }[] =>
  message.type === "assistant" ? (message.message.content as { type: string }[]).filter((block) => block.type === "tool_use") as never : []

export const recording = (name: string): SDKMessage[] =>
  readFileSync(join(import.meta.dirname, "fixtures", `${name}.jsonl`), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line) as SDKMessage)

/** What a test may look at and do to the sessions it stood in for. */
export interface StubSessions {
  open: (config: SessionConfig) => Session
  /** Every session opened, with the config it was opened with. */
  opened: { config: SessionConfig; sent: string[]; interrupted: number; closed: boolean; die: (error?: Error) => void }[]
}

export function stubSessions(name: string, { pace = 0 }: { pace?: number } = {}): StubSessions {
  const opened: StubSessions["opened"] = []
  return {
    opened,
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
      const record = { config, sent: [] as string[], interrupted: 0, closed: false, die: (error?: Error) => push(error ?? null) }
      opened.push(record)
      let turn = 0
      /** The asking under way, if any: stopping the turn withdraws it. */
      let asking: AbortController | null = null
      const useTool = async (use: { id: string; name: string; input: Record<string, unknown> }) => {
        if (READ_TOOLS.includes(use.name)) return
        asking = new AbortController()
        const answer = config.ask ? await config.ask(use.name, use.input, { signal: asking.signal, toolUseID: use.id, requestId: use.id }) : null
        asking = null
        if (answer?.behavior !== "allow") return
        if (use.name !== "mcp__fitz__set_translation") throw new Error(`the stand-in for Claude Code cannot use ${use.name}`)
        setTranslation({ book: config.book, writer: config.writer }, answer.updatedInput ?? use.input, use.id)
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
            yield next
            for (const use of toolUses(next)) await useTool(use)
          }
        })(),
        send(text: string) {
          record.sent.push(text)
          const messages = turns[turn++ % turns.length]!
          for (const message of messages) push(message)
          // the uuid Claude Code echoes for this message, as recorded
          const echo = messages.find((m) => m.type === "user" && typeof (m as { message: { content: unknown } }).message.content === "string")
          return (echo as { uuid?: string } | undefined)?.uuid ?? ""
        },
        async interrupt() {
          record.interrupted++
          asking?.abort()
        },
        async close() {
          record.closed = true
          push(null)
        },
      }
    },
  }
}

/** A stand-in for Claude Code's files: a conversation read back is the recording as the SDK read it back when it was
 *  made (fixtures/*.stored.json) — the whole of it, however much was replayed. Nothing is kept or put back; what was
 *  asked for is noted. */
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
