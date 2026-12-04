// How a conversation with Claude is laid out on the page, worked out apart from drawing it so that it can be tested
// alone (blocks.test.ts). Types only from elsewhere: Node runs the test without the page's import aliases.
import type { Conversation, Item } from "@shared/fold.ts"
import type { Ask } from "@shared/live-protocol.ts"

export type Step = Extract<Item, { type: "thinking" | "tool" }>
/** Within one of Claude's messages: its words; a run of thinking and tools, drawn as one trace; or a write it asks to
 *  make, which ends a run. */
export type Run =
  | { type: "text"; key: string; text: string; live: boolean }
  | { type: "activity"; key: string; steps: Step[]; /** Thinking still being written: "" before any of it has come. */ thinking: string | null }
  | { type: "approval"; key: string; ask: Ask }
export type Block = { type: "user"; key: string; text: string } | { type: "claude"; key: string; runs: Run[] }

/** The conversation as it is drawn: each thing the translator said, and between them Claude's message, its words and
 *  its runs of thinking and tools as shadcn's trace pattern groups them. A tool waiting for the translator's answer is
 *  its question, in its place (`asks`). What is being written goes at the end, and so does Claude's thinking before
 *  anything of it has come. A turn's end ends a message. */
export function blocksOf(items: Item[], live: Conversation["live"], working: boolean, asks: readonly Ask[] = []): Block[] {
  const blocks: Block[] = []
  const asked = new Map(asks.map((ask) => [ask.toolUseId, ask]))
  const claude = (key: string) => {
    const last = blocks.at(-1)
    if (last?.type === "claude") return last.runs
    const runs: Run[] = []
    blocks.push({ type: "claude", key, runs })
    return runs
  }
  const activity = (key: string, runs: Run[]) => {
    const last = runs.at(-1)
    if (last?.type === "activity") return last
    const run: Run = { type: "activity", key, steps: [], thinking: null }
    runs.push(run)
    return run
  }
  items.forEach((item, i) => {
    const key = String(i)
    if (item.type === "user") blocks.push({ type: "user", key, text: item.text })
    else if (item.type === "turn") blocks.push({ type: "claude", key, runs: [] })
    else if (item.type === "text") {
      if (item.text.trim()) claude(key).push({ type: "text", key, text: item.text, live: false })
    } else {
      const ask = item.type === "tool" ? asked.get(item.id) : undefined
      if (ask) {
        claude(key).push({ type: "approval", key, ask })
        asked.delete(ask.toolUseId)
      } else activity(key, claude(key)).steps.push(item)
    }
  })
  // a turn's end leaves an empty message behind it: what comes next begins there
  const runs = claude("live")
  // a question whose tool call is not in the conversation (yet): asked all the same, at the end
  for (const ask of asked.values()) runs.push({ type: "approval", key: `ask-${ask.toolUseId}`, ask })
  if (live?.kind === "text") runs.push({ type: "text", key: "live", text: live.text, live: true })
  else if (live?.kind === "thinking") activity("live", runs).thinking = live.text
  // working, and nothing of it to show yet: not while a tool runs, nor while the translator is asked
  else if (working && !asks.length && !items.some((item) => item.type === "tool" && item.status === "running")) activity("live", runs).thinking = ""
  return blocks.filter((block) => block.type === "user" || block.runs.length)
}
