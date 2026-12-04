import type { Conversation, Item } from "@shared/fold.ts"

import { AssistantText } from "@/components/agent/assistant-text"
import { Reasoning } from "@/components/agent/reasoning"
import { ToolCall } from "@/components/agent/tool-call"
import { UserMessage } from "@/components/agent/user-message"
import { Message, MessageContent } from "@/components/ui/message"
import { Trace } from "@/components/ui/trace"

type Step = Extract<Item, { type: "thinking" | "tool" }>
/** Within one of Claude's messages: its words, or a run of thinking and tools, drawn as one trace. */
type Run = { type: "text"; key: string; text: string; live: boolean } | { type: "activity"; key: string; steps: Step[]; thinking: string | null }
type Block = { type: "user"; key: string; text: string } | { type: "claude"; key: string; runs: Run[] }

/** The conversation as it is drawn: each thing the translator said, and between them Claude's message, its words and
 *  its runs of thinking and tools as shadcn's trace pattern groups them. What is being written goes at the end, and
 *  so does Claude's thinking before anything of it has come. A turn's end ends a message, and is drawn by the panel. */
export function blocksOf(items: Item[], live: Conversation["live"], working: boolean): Block[] {
  const blocks: Block[] = []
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
    } else activity(key, claude(key)).steps.push(item)
  })
  // a turn's end leaves an empty message behind it: what comes next begins there
  const runs = claude("live")
  if (live?.kind === "text") runs.push({ type: "text", key: "live", text: live.text, live: true })
  else if (live?.kind === "thinking") activity("live", runs).thinking = live.text
  else if (working && !items.some((item) => item.type === "tool" && item.status === "running")) activity("live", runs).thinking = ""
  return blocks.filter((block) => block.type === "user" || block.runs.length)
}

/** What was said in a conversation with Claude, and what Claude is doing now. `undone`: the tool calls whose writes
 *  were taken back. */
export function ConversationView({ conversation, working, undone = new Set() }: { conversation: Pick<Conversation, "items" | "live">; working: boolean; undone?: ReadonlySet<string> }) {
  return blocksOf(conversation.items, conversation.live, working).map((block) =>
    block.type === "user" ? (
      <UserMessage key={block.key} text={block.text} />
    ) : (
      <Message key={block.key}>
        <MessageContent className="gap-3">
          {block.runs.map((run) =>
            run.type === "text" ? (
              <AssistantText key={run.key} text={run.text} live={run.live} />
            ) : (
              <Trace key={run.key}>
                {run.steps.map((step, i) => (step.type === "thinking" ? <Reasoning key={i} text={step.text} /> : <ToolCall key={step.id} tool={step} undone={undone.has(step.id)} />))}
                {run.thinking !== null && <Reasoning text={run.thinking} running />}
              </Trace>
            ),
          )}
        </MessageContent>
      </Message>
    ),
  )
}
