import { applyMessage, emptyConversation, foldAll, type Conversation } from "@shared/fold.ts"
import type { Ask } from "@shared/live-protocol.ts"

// Conversations with the real Claude Code, as it said them (server/agent/fixtures, recorded for the server's tests).
const files = import.meta.glob<string>("../../../server/agent/fixtures/*.jsonl", { query: "?raw", import: "default", eager: true })
// the same conversations as the SDK reads them back from Claude Code's file: what opening one again shows
const storedFiles = import.meta.glob<string>("../../../server/agent/fixtures/*.stored.json", { query: "?raw", import: "default", eager: true })

export interface Recorded {
  name: string
  /** Where it ended. */
  end: Conversation
  /** The conversation opened again, from Claude Code's file (the turns' ends the app keeps are not in it). */
  readBack: Conversation | null
  /** Where it was at moments worth seeing, as the page saw them then: the first of each. */
  moments: { label: string; state: Conversation; asks?: Ask[] }[]
}

/** The moments looked for as a recording is folded, in the order they come. */
const MOMENTS: { label: string; is: (state: Conversation) => boolean }[] = [
  { label: "Waiting for the first word", is: (s) => s.status === "running" && s.live === null && s.items.at(-1)?.type === "user" },
  { label: "Thinking", is: (s) => s.live?.kind === "thinking" && s.live.text.length > 80 },
  { label: "Compacting", is: (s) => s.compacting },
  { label: "Writing a tool's input", is: (s) => s.live?.kind === "tool" && s.live.text.length > 30 },
  { label: "Using a tool", is: (s) => s.items.at(-1)?.type === "tool" && s.items.some((i) => i.type === "tool" && i.status === "running") },
  { label: "Writing", is: (s) => s.live?.kind === "text" && s.live.text.length > 40 },
]

/** The question the server would put while Claude's first translation in a recording waits: the recordings keep the
 *  call, not the question, so it is made here from what Claude sent (as if the paragraph had no translation yet). */
function asking(state: Conversation): Ask[] | null {
  const last = state.items.at(-1)
  if (last?.type !== "tool" || last.status !== "running" || last.name !== "mcp__fitz__set_translation") return null
  const input = last.input as { id?: unknown; text?: unknown }
  if (typeof input.id !== "number" || typeof input.text !== "string") return null
  return [{ toolUseId: last.id, tool: "set_translation", preview: { kind: "translation", segmentId: input.id, before: "", after: input.text, status: "untranslated", demoted: false } }]
}

function fold(name: string, text: string): Recorded {
  let state = emptyConversation
  const moments: Recorded["moments"] = []
  for (const line of text.split("\n")) {
    if (!line.trim()) continue
    state = applyMessage(state, JSON.parse(line))
    for (const moment of MOMENTS) if (!moments.some((m) => m.label === moment.label) && moment.is(state)) moments.push({ label: moment.label, state })
    const asks = moments.some((m) => m.asks) ? null : asking(state)
    if (asks) moments.push({ label: "Asking to write (the question made up from the call)", state, asks })
  }
  const stored = Object.entries(storedFiles).find(([path]) => path.endsWith(`/${name}.stored.json`))?.[1]
  return { name, end: state, readBack: stored ? foldAll(JSON.parse(stored) as unknown[]) : null, moments }
}

export const recordings: Recorded[] = Object.entries(files)
  .map(([path, text]) => fold(path.replace(/^.*\/|\.jsonl$/g, ""), text))
  .sort((a, b) => a.name.localeCompare(b.name))
