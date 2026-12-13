import { Add01Icon, ArrowExpand01Icon, Clock01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import type { Item } from "@shared/fold.ts"
import type { Ask, ModelChoice } from "@shared/live-protocol.ts"

import { ConversationHeader } from "@/components/agent/conversation-header"
import { ConversationLog } from "@/components/agent/conversation-log"
import { ConversationView } from "@/components/agent/conversation-view"
import { ModelEffort } from "@/components/agent/model-effort"
import { PromptInput } from "@/components/agent/prompt-input"
import { UsageGauge } from "@/components/agent/usage-gauge"
import { Button } from "@/components/ui/button"
import { InputGroupButton } from "@/components/ui/input-group"
import type { ConversationStatus } from "@/lib/conversation-status"

const none = () => {}

/** The model the conversation is with, as Claude Code offers it (its supportedModels(), which the server asks for). */
const MODELS: ModelChoice[] = [{ value: "claude-opus-5-5", name: "Opus 5.5", efforts: ["low", "medium", "high", "xhigh", "max"] }]

/** Claude's panel beside the book, as chat-view.tsx lays it out: the conversation's head with what is done with
 *  conversations, what was said (the app's own ConversationView, from the conversation's items and the writes Claude
 *  waits to be let make), and the place to write. Its parts that ask the server for something — the list of
 *  conversations, the usage card — are drawn as their buttons only, which is all a still shows of them. */
export function ClaudePanel({ title, status, items, asks = [], working = false }: {
  title: string | null
  status: ConversationStatus
  items: Item[]
  asks?: Ask[]
  working?: boolean
}) {
  return (
    <section data-claude aria-label="Agent" className="flex h-full flex-col text-sm">
      <ConversationHeader title={title} status={status}>
        <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label="Conversations">
          <HugeiconsIcon icon={Clock01Icon} strokeWidth={2} />
        </Button>
        <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label="New conversation">
          <HugeiconsIcon icon={Add01Icon} strokeWidth={2} />
        </Button>
        <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label="Open as a page">
          <HugeiconsIcon icon={ArrowExpand01Icon} strokeWidth={2} />
        </Button>
      </ConversationHeader>
      <ConversationLog className="min-h-0 flex-1">
        <ConversationView conversation={{ items, live: null, compacting: false, retry: null }} working={working} asks={asks} />
      </ConversationLog>
      <div className="shrink-0 p-3 pt-1">
        <PromptInput
          value=""
          onChange={none}
          onSubmit={none}
          onStop={none}
          working={working}
          placeholder="Message the agent"
          leading={<ModelEffort models={MODELS} model="claude-opus-5-5" effort="medium" onModel={none} onEffort={none} />}
          // the usage card's button, its gauge at how full the context is (usage-card.tsx)
          usage={
            <InputGroupButton size="icon-sm" variant="ghost" className="rounded-full" aria-label="Context and plan usage">
              <UsageGauge percent={4} arc />
            </InputGroupButton>
          }
        />
      </div>
    </section>
  )
}
