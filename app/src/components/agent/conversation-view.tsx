import type { Conversation } from "@shared/fold.ts"
import type { Ask } from "@shared/live-protocol.ts"

import { AssistantText } from "@/components/agent/assistant-text"
import { blocksOf, type Block, type Changes } from "@/components/agent/blocks"
import { Compaction } from "@/components/agent/compaction"
import { Notice } from "@/components/agent/notice"
import { partialJson } from "@/components/agent/partial-json"
import { Reasoning } from "@/components/agent/reasoning"
import { Refusal } from "@/components/agent/refusal"
import { Retrying } from "@/components/agent/retrying"
import { ToolCall } from "@/components/agent/tool-call"
import { TurnEnd } from "@/components/agent/turn-end"
import { UserMessage } from "@/components/agent/user-message"
import { WriteApproval, type Decision } from "@/components/agent/write-approval"
import { Message, MessageContent } from "@/components/ui/message"
import { MessageScrollerItem } from "@/components/ui/message-scroller"
import { Trace } from "@/components/ui/trace"
import type { Sending } from "@/lib/sending"

/** What was said in a conversation with Claude, what Claude is doing now, and the writes it waits to be let make: the
 *  rows of a conversation log (conversation-log.tsx), inside which it is drawn. `changes`: Claude's writes as the book has them now — what Undo takes back, and which are struck out. */
export function ConversationView({
  conversation,
  working,
  asks = [],
  changes,
  onAnswer,
  onUndo,
  sending,
}: {
  conversation: Pick<Conversation, "items" | "live" | "compacting" | "retry">
  working: boolean
  asks?: readonly Ask[]
  changes?: Changes
  onAnswer?: (toolUseId: string, decision: Decision) => void
  /** Take back these writes of Claude's: a turn's and every later one's. */
  onUndo?: (toolUseIds: string[]) => void
  /** What the translator sent and Claude Code has not yet said back: theirs at once, at the end. */
  sending?: readonly Sending[]
}) {
  const undone = changes?.undone ?? new Set<string>()
  const draw = (block: Block) =>
    block.type === "user" ? (
      <UserMessage key={block.key} text={block.text} onUndo={onUndo && block.undo.length ? () => onUndo(block.undo) : undefined} />
    ) : block.type === "compact" ? (
      <Compaction key={block.key} item={block.item} />
    ) : block.type === "retry" ? (
      <Retrying key={block.key} retry={block.retry} />
    ) : (
      <Message key={block.key}>
        <MessageContent className="gap-3">
          {block.runs.map((run) =>
            run.type === "text" ? (
              <AssistantText key={run.key} text={run.text} live={run.live} />
            ) : run.type === "approval" ? (
              <WriteApproval key={run.key} ask={run.ask} onAnswer={(decision) => onAnswer?.(run.ask.toolUseId, decision)} />
            ) : run.type === "refusal" ? (
              <Refusal key={run.key} refusal={run.refusal} />
            ) : run.type === "notice" ? (
              <Notice key={run.key} level={run.notice.level} content={run.notice.content} />
            ) : (
              <Trace key={run.key}>
                {run.steps.map((step, i) => (step.type === "thinking" ? <Reasoning key={i} text={step.text} ms={step.ms} /> : <ToolCall key={step.id} tool={step} undone={undone.has(step.id)} />))}
                {run.thinking !== null && <Reasoning text={run.thinking.text} tokens={run.thinking.tokens} running />}
                {run.writing && <ToolCall tool={{ type: "tool", id: run.writing.id, name: run.writing.name, input: partialJson(run.writing.text), status: "running", result: null }} writing />}
              </Trace>
            ),
          )}
          {block.end && <TurnEnd end={block.end} />}
        </MessageContent>
      </Message>
    )
  // each its own row of shadcn's message scroller: what the translator says is where a turn begins, brought up as it is
  // sent (scrollAnchor), as shadcn's chat has it
  return blocksOf({ items: conversation.items, live: conversation.live, working, compacting: conversation.compacting, retry: conversation.retry, asks, changes, sending }).map((block) => (
    <MessageScrollerItem key={block.key} messageId={block.key} scrollAnchor={block.type === "user"}>
      {draw(block)}
    </MessageScrollerItem>
  ))
}
