import type { Conversation } from "@shared/fold.ts"
import type { Ask } from "@shared/live-protocol.ts"

import { AssistantText } from "@/components/agent/assistant-text"
import { blocksOf } from "@/components/agent/blocks"
import { Reasoning } from "@/components/agent/reasoning"
import { ToolCall } from "@/components/agent/tool-call"
import { UserMessage } from "@/components/agent/user-message"
import { WriteApproval, type Decision } from "@/components/agent/write-approval"
import { Message, MessageContent } from "@/components/ui/message"
import { Trace } from "@/components/ui/trace"

/** What was said in a conversation with Claude, what Claude is doing now, and the writes it waits to be let make.
 *  `undone`: the tool calls whose writes were taken back. */
export function ConversationView({
  conversation,
  working,
  asks = [],
  onAnswer,
  undone = new Set(),
}: {
  conversation: Pick<Conversation, "items" | "live">
  working: boolean
  asks?: readonly Ask[]
  onAnswer?: (toolUseId: string, decision: Decision) => void
  undone?: ReadonlySet<string>
}) {
  return blocksOf(conversation.items, conversation.live, working, asks).map((block) =>
    block.type === "user" ? (
      <UserMessage key={block.key} text={block.text} />
    ) : (
      <Message key={block.key}>
        <MessageContent className="gap-3">
          {block.runs.map((run) =>
            run.type === "text" ? (
              <AssistantText key={run.key} text={run.text} live={run.live} />
            ) : run.type === "approval" ? (
              <WriteApproval key={run.key} ask={run.ask} onAnswer={(decision) => onAnswer?.(run.ask.toolUseId, decision)} />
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
