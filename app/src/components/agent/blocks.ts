// How a conversation with Claude is laid out on the page, worked out apart from drawing it so that it can be tested
// alone (blocks.test.ts). Types only from elsewhere: Node runs the test without the page's import aliases.
import type { Checks } from "@shared/checks.ts"
import type { Conversation, Item, Retry } from "@shared/fold.ts"
import type { Ask } from "@shared/live-protocol.ts"

import type { Sending } from "../../lib/sending.ts"

export type Step = Extract<Item, { type: "thinking" | "tool" }>
/** Within one of Claude's messages: its words; a run of thinking and tools, drawn as one trace; or a write it asks to
 *  make, which ends a run. */
export type Run =
  | { type: "text"; key: string; text: string; live: boolean }
  | {
      type: "activity"
      key: string
      steps: Step[]
      /** Thinking still being written, and about how many tokens it has come to: "" and null before any of it has. */
      thinking: { text: string; tokens: number | null } | null
      /** A tool call whose input Claude is still writing: its id, name, and the input as far as it has come (JSON). */
      writing: { id: string; name: string; text: string } | null
    }
  | { type: "approval"; key: string; ask: Ask }
  /** A model that declined to answer, where its answer would have been; a line Claude Code put there. */
  | { type: "refusal"; key: string; refusal: Extract<Item, { type: "refusal" }> }
  | { type: "notice"; key: string; notice: Extract<Item, { type: "notice" }> }
/** How one of Claude's messages ended: what is said under it. */
export interface End {
  /** How long the turn took, when it is known. */
  ms: number | null
  /** The app's verdict on what Claude wrote in it; none once all it wrote was taken back. */
  verdict: Checks | null
  /** The paragraphs it judged that have changed since: it was given on another version of them. */
  changed?: number[]
  /** The translator stopped it. */
  stopped: boolean
  /** It ended on Claude Code's own error: its code ("authentication_failed"…). */
  error: string | null
}
export type Block =
  | { type: "user"; key: string; text: string; /** What "Undo from here" takes back: Claude's writes that stand, from here on. */ undo: string[] }
  | { type: "claude"; key: string; runs: Run[]; end: End | null }
  /** Claude Code compacted the conversation here — or, with no item, is compacting it now. */
  | { type: "compact"; key: string; item: Extract<Item, { type: "compact" }> | null }
  /** A request being tried again, while it is. */
  | { type: "retry"; key: string; retry: Retry }

/** Claude's writes in the conversation as the book has them now (`agentChanges`): standing, or taken back. */
export interface Changes {
  standing: ReadonlySet<string>
  undone: ReadonlySet<string>
  /** The versions the paragraphs verdicts were given on are at now (`segmentVersions`), by id; until they are known,
   *  none. */
  versions?: Readonly<Record<string, number>>
}
const NO_CHANGES: Changes = { standing: new Set(), undone: new Set() }

/** The conversation as it is drawn: each thing the translator said, and between them Claude's message, its words and
 *  its runs of thinking and tools as shadcn's trace pattern groups them, with how it ended under it. A tool waiting for
 *  the translator's answer is its question, in its place. A compaction stands between messages, ending the one before.
 *  What is being written goes at the end, and so does Claude's thinking before anything of it has come — or, while
 *  Claude Code compacts the conversation or tries a request again, that it does. What the translator has sent and
 *  Claude Code has not yet said back (`sending`) is theirs at once, after everything — under its uuid, as the
 *  message it becomes is, so that its row stays as it is when it does. */
export function blocksOf({
  items,
  live = null,
  working = false,
  compacting = false,
  retry = null,
  asks = [],
  changes = NO_CHANGES,
  sending = [],
}: {
  items: Item[]
  live?: Conversation["live"]
  working?: boolean
  compacting?: boolean
  retry?: Retry | null
  asks?: readonly Ask[]
  changes?: Changes
  sending?: readonly Sending[]
}): Block[] {
  const blocks: Block[] = []
  const asked = new Map(asks.map((ask) => [ask.toolUseId, ask]))
  // Claude's message being added to: a turn's end closes it, and what comes after begins another. Keyed by the row it
  // answers (what the translator said, as a rule), so that its row is one from before anything of it has come to its
  // end: keyed by its first item, it was another row once that came, and the message scroller, seeing a row go and
  // another come, took it for a message sent and scrolled to the conversation's first (docs: stable messageId values)
  let open: Extract<Block, { type: "claude" }> | null = null
  const claude = () => {
    if (!open) blocks.push((open = { type: "claude", key: `${blocks.at(-1)?.key ?? "start"}:reply`, runs: [], end: null }))
    return open.runs
  }
  const activity = (key: string, runs: Run[]) => {
    const last = runs.at(-1)
    if (last?.type === "activity") return last
    const run: Run = { type: "activity", key, steps: [], thinking: null, writing: null }
    runs.push(run)
    return run
  }
  // the tool calls of the turn under way, for its verdict
  let tools: string[] = []
  items.forEach((item, i) => {
    const key = String(i)
    if (item.type === "user") {
      open = null
      blocks.push({ type: "user", key: item.uuid || key, text: item.text, undo: working ? [] : undoFrom(items, i, changes.standing) })
    } else if (item.type === "compact") {
      open = null
      blocks.push({ type: "compact", key, item })
    } else if (item.type === "turn") {
      claude()
      const allUndone = tools.some((id) => changes.undone.has(id)) && !tools.some((id) => changes.standing.has(id))
      const stopped = item.reason === "stopped"
      const { versions } = changes
      const changed = item.checks?.versions && versions ? Object.entries(item.checks.versions).flatMap(([id, version]) => (versions[id] === version ? [] : [Number(id)])) : []
      open!.end = { ms: item.ms, verdict: allUndone ? null : item.checks, ...(changed.length > 0 && { changed }), stopped, error: !stopped && item.isError ? item.reason : null }
      open = null
      tools = []
    } else if (item.type === "text") {
      if (item.text.trim()) claude().push({ type: "text", key, text: item.text, live: false })
    } else if (item.type === "refusal") {
      claude().push({ type: "refusal", key, refusal: item })
    } else if (item.type === "notice") {
      claude().push({ type: "notice", key, notice: item })
    } else {
      if (item.type === "tool") tools.push(item.id)
      const ask = item.type === "tool" ? asked.get(item.id) : undefined
      if (ask) {
        claude().push({ type: "approval", key, ask })
        asked.delete(ask.toolUseId)
      } else activity(key, claude()).steps.push(item)
    }
  })
  for (const sent of sending) {
    open = null
    blocks.push({ type: "user", key: sent.uuid, text: sent.text, undo: [] })
  }
  const runs = claude()
  // a question whose tool call is not in the conversation (yet): asked all the same, at the end
  for (const ask of asked.values()) runs.push({ type: "approval", key: `ask-${ask.toolUseId}`, ask })
  if (live?.kind === "text") runs.push({ type: "text", key: "live", text: live.text, live: true })
  else if (live?.kind === "thinking") activity("live", runs).thinking = { text: live.text, tokens: live.tokens }
  else if (live?.kind === "tool") activity("live", runs).writing = { id: live.id, name: live.name, text: live.text }
  // working, and nothing of it to show yet: not while a tool runs, nor while the translator is asked, nor while the
  // conversation is compacted (which says so itself, below)
  else if (working && !compacting && !retry && !asks.length && !items.some((item) => item.type === "tool" && item.status === "running")) activity("live", runs).thinking = { text: "", tokens: null }
  if (compacting) blocks.push({ type: "compact", key: "compacting", item: null })
  // a request tried again is what is happening now, said last
  if (retry) blocks.push({ type: "retry", key: "retry", retry })
  // a message with nothing in it is not drawn — unless how it ended has something to say (a turn that failed at once)
  return blocks.filter((block) => block.type !== "claude" || block.runs.length || block.end?.verdict || block.end?.stopped || block.end?.error)
}

/** Claude's writes that still stand from the thing said at `at` on, if the turn it began wrote one of them: "Undo from
 *  here" takes back that turn's and every later one's. */
function undoFrom(items: Item[], at: number, standing: ReadonlySet<string>): string[] {
  const next = items.findIndex((item, i) => i > at && item.type === "user")
  const standingIn = (from: number, to?: number) => items.slice(from, to).flatMap((item) => (item.type === "tool" && standing.has(item.id) ? [item.id] : []))
  return standingIn(at, next === -1 ? undefined : next).length ? standingIn(at) : []
}
