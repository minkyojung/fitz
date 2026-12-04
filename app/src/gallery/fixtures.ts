import { applyMessage, emptyConversation, type Conversation } from "@shared/fold.ts"

// Conversations with the real Claude Code, as it said them (server/agent/fixtures, recorded for the server's tests).
const files = import.meta.glob<string>("../../../server/agent/fixtures/*.jsonl", { query: "?raw", import: "default", eager: true })

export interface Recorded {
  name: string
  /** Where it ended. */
  end: Conversation
  /** Where it was at moments worth seeing, as the page saw them then: the first of each. */
  moments: { label: string; state: Conversation }[]
}

/** The moments looked for as a recording is folded, in the order they come. */
const MOMENTS: { label: string; is: (state: Conversation) => boolean }[] = [
  { label: "Waiting for the first word", is: (s) => s.status === "running" && s.live === null && s.items.at(-1)?.type === "user" },
  { label: "Thinking", is: (s) => s.live?.kind === "thinking" && s.live.text.length > 80 },
  { label: "Using a tool", is: (s) => s.items.at(-1)?.type === "tool" && s.items.some((i) => i.type === "tool" && i.status === "running") },
  { label: "Writing", is: (s) => s.live?.kind === "text" && s.live.text.length > 40 },
]

function fold(name: string, text: string): Recorded {
  let state = emptyConversation
  const moments: Recorded["moments"] = []
  for (const line of text.split("\n")) {
    if (!line.trim()) continue
    state = applyMessage(state, JSON.parse(line))
    for (const moment of MOMENTS) if (!moments.some((m) => m.label === moment.label) && moment.is(state)) moments.push({ label: moment.label, state })
  }
  return { name, end: state, moments }
}

export const recordings: Recorded[] = Object.entries(files)
  .map(([path, text]) => fold(path.replace(/^.*\/|\.jsonl$/g, ""), text))
  .sort((a, b) => a.name.localeCompare(b.name))
