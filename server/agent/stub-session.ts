// A stand-in for Claude Code that replays a recording (fixtures/*.jsonl): each message sent is answered with the
// recording's next turn — everything up to and including its `result`. For tests of what stands on a session; it
// spends nothing and starts no process.
import { readFileSync } from "node:fs"
import { join } from "node:path"

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk"

import type { Session, SessionConfig } from "./session.ts"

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
        },
        async close() {
          record.closed = true
          push(null)
        },
      }
    },
  }
}
