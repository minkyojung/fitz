import { Add01Icon, Clock01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react"
import { toast } from "sonner"

import { emptyConversation } from "@shared/fold.ts"
import { EFFORTS, WRITE_TOOLS, type Place } from "@shared/live-protocol.ts"
import type { AgentChange } from "@shared/protocol.ts"

import { ConversationHeader } from "@/components/agent/conversation-header"
import { ConversationLog } from "@/components/agent/conversation-log"
import { ConversationStart } from "@/components/agent/conversation-start"
import { ConversationView } from "@/components/agent/conversation-view"
import { ModelEffort } from "@/components/agent/model-effort"
import { PromptInput } from "@/components/agent/prompt-input"
import { UsageCard } from "@/components/agent/usage-card"
import { UsageLimit } from "@/components/agent/usage-limit"
import { WritesLost } from "@/components/agent/writes-lost"
import { Button } from "@/components/ui/button"
import { MessageScrollerItem } from "@/components/ui/message-scroller"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { request } from "@/data/api"
import { useClaude, useConversations, type Chat } from "@/hooks/use-claude"
import { useClaudeAuth } from "@/hooks/use-claude-auth"
import { useLoad } from "@/hooks/use-load"
import { conversationStatus, type ConversationStatus } from "@/lib/conversation-status"
import { modelKey, nextEffort } from "@/lib/model-keys"
import { writesLostSaid } from "@/lib/notices"
import { cn } from "@/lib/utils"
import { useModels } from "@/hooks/use-models"
import { useNow } from "@/hooks/use-now"

const NO_CHANGES: AgentChange[] = []
/** Claude Code's errors of a sign-in: the panel asks after it again. */
const SIGN_IN_ERRORS = new Set(["authentication_failed", "oauth_org_not_allowed"])

/** When a conversation was last used, as the list says it: the server's time is UTC. */
const usedOn = (usedAt: string) => new Date(`${usedAt.replace(" ", "T")}Z`).toLocaleDateString(undefined, { month: "short", day: "numeric" })

/** The conversations there are, to open one of them. */
function ConversationList({ current, onPick }: { current: string; onPick: (convId: string) => void }) {
  const [open, setOpen] = useState(false)
  const listed = useConversations(open)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="ghost" size="icon-sm" className="app-no-drag text-muted-foreground" aria-label="Conversations" title="Conversations" />}>
        <HugeiconsIcon icon={Clock01Icon} strokeWidth={2} />
      </PopoverTrigger>
      <PopoverContent align="end" className="flex max-h-96 w-80 flex-col gap-0.5 overflow-auto p-1">
        {listed === null ? (
          <p className="p-2 text-xs text-muted-foreground">Loading…</p>
        ) : listed.length === 0 ? (
          <p className="p-2 text-xs text-muted-foreground">No conversations yet.</p>
        ) : (
          listed.map((conversation) => (
            <button
              key={conversation.id}
              type="button"
              data-conversation-id={conversation.id}
              aria-current={conversation.id === current || undefined}
              className="flex items-baseline gap-2 rounded-[calc(var(--radius-3xl)-(--spacing(1)))] px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted aria-[current=true]:bg-muted"
              onClick={() => {
                setOpen(false)
                onPick(conversation.id)
              }}
            >
              <span className="min-w-0 flex-1 truncate">{conversation.title ?? "Untitled"}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{usedOn(conversation.usedAt)}</span>
            </button>
          ))
        )}
      </PopoverContent>
    </Popover>
  )
}

/** A head for the conversation drawn by what puts it somewhere: its name, what Claude is doing, and what is done with it. */
export type Head = (head: { title: string | null; status: ConversationStatus; actions: ReactNode }) => ReactNode

/** The conversation with Claude, wherever it is put: this window's conversation, a way to begin another, and the ones
 *  from before. It fills what it is put in; where that is — beside the book, or in its place — is for what puts it there
 *  to say. */
export function ChatView({ chat, changes, place, actions, head, column }: {
  /** Which conversation, and what is being written to it: the window's, kept above wherever it is shown. */
  chat: Chat
  /** Counts the book's changes: a new number asks again which of Claude's writes stand. */
  changes: number
  /** Where in the book the translator is now, said to Claude with what they send; null when nowhere. */
  place: () => Place | null
  /** What is done with it where it is put, at its head after what is done with conversations. */
  actions?: ReactNode
  /** Its head drawn by what puts it there — the window's own header, in the book's place — in place of its own row. */
  head?: Head
  /** How wide what is said, and the place to write, are drawn, centred: where it is put is wider than a panel. The
   *  whole width when not given. */
  column?: string
}) {
  const { convId, open } = chat
  return (
    <section data-claude aria-label="Claude" className="flex h-full flex-col text-sm">
      <Thread
        key={convId}
        convId={convId}
        draft={chat.draft}
        setDraft={chat.setDraft}
        know={chat.know}
        changes={changes}
        place={place}
        head={head}
        column={column}
        actions={
          <>
            <ConversationList current={convId} onPick={open} />
            <Button variant="ghost" size="icon-sm" className="app-no-drag text-muted-foreground" aria-label="New conversation" title="New conversation" onClick={() => open(crypto.randomUUID())}>
              <HugeiconsIcon icon={Add01Icon} strokeWidth={2} />
            </Button>
            {actions}
          </>
        }
      />
    </section>
  )
}

/** One conversation: its name and what Claude is doing, what was said, and a place to write. `actions`: what is done
 *  with conversations, at the head beside its name. */
function Thread({ convId, draft, setDraft, know, changes, place, actions, head, column }: {
  convId: string
  draft: string
  setDraft: (draft: string) => void
  know: (convId: string) => void
  changes: number
  place: () => Place | null
  actions: ReactNode
  head?: Head
  column?: string
}) {
  const { conversation, asks, error, working, send, stop, answer, choice, choose, title, sending } = useClaude(convId)
  // the server has it once it gives it: from then on it is looked at while not shown
  const given = conversation !== null
  useEffect(() => {
    if (given) know(convId)
  }, [given, convId, know])
  // the models offered, asked for as the panel opens, each time the model's popover opens and after each turn: a
  // Claude Code started since knows them
  const [choosing, setChoosing] = useState(false)
  const turnsEnded = conversation?.items.filter((item) => item.type === "turn").length ?? 0
  const models = useModels(convId, `${choosing}:${turnsEnded}`)
  // ⌃⌘1… the models as offered, ⇧⌘/ the chosen model's next effort: from anywhere while the panel is open, the place
  // to write included (model-keys.ts) — but where something took them as its own first (a memo being written, whose
  // kinds and audience they choose there). The server fits an effort to the model, and says back what is chosen.
  const onModelKey = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented) return
    const key = modelKey(event)
    if (!key || !choice || signedOut) return
    const offered = models ?? []
    if (key.kind === "model") {
      const model = offered[key.index]
      if (!model) return
      event.preventDefault()
      if (model.value !== choice.model) choose({ model: model.value, effort: choice.effort })
      return
    }
    event.preventDefault()
    const efforts = offered.find((m) => m.value === choice.model)?.efforts ?? EFFORTS
    choose({ model: choice.model, effort: nextEffort(efforts, choice.effort) })
  })
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => onModelKey(event)
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])
  const items = conversation?.items ?? []
  // asked after as the panel opens, and again after each turn that ended for want of a sign-in
  const { auth, signIn, opened } = useClaudeAuth(items.filter((item) => item.type === "turn" && SIGN_IN_ERRORS.has(item.reason)).length)
  // signed out, nothing is sent: what is sent then is refused, and the refusal kept in the conversation's file for good
  const signedOut = auth?.loggedIn === false
  // what the plan's limit is said from: when it resets is said again as time passes
  const now = useNow()
  // the plan's limit as Claude Code last said it, and the one the translator closed: another said is shown again
  const limit = conversation?.limit ?? null
  const limitKey = JSON.stringify(limit)
  const [dismissedLimit, setDismissedLimit] = useState<string | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)

  // Claude's writes in this conversation, and which of their changes still stand in the book
  const wrote = items.flatMap((item) => (item.type === "tool" && WRITE_TOOLS.includes(item.name) && item.status === "done" ? [item.id] : []))
  const loaded = useLoad(wrote.join(" "), (signal) => (wrote.length ? request("agentChanges", { toolUseIds: wrote }, signal) : Promise.resolve(NO_CHANGES)), changes)
  const made = loaded.status === "ready" ? loaded.data : NO_CHANGES
  // the versions the paragraphs judged in it are at now, for each verdict to say whether it checked them as they are
  const judged = [...new Set(items.flatMap((item) => (item.type === "turn" && item.checks?.versions ? Object.keys(item.checks.versions).map(Number) : [])))]
  const versions = useLoad(judged.join(" "), (signal) => (judged.length ? request("segmentVersions", { ids: judged }, signal) : Promise.resolve({})), changes)
  const writes = {
    standing: new Set(made.filter((change) => !change.undone).map((change) => change.toolUseId)),
    undone: new Set(made.filter((change) => change.undone).map((change) => change.toolUseId)),
    ...(versions.status === "ready" && { versions: versions.data }),
  }
  /** Take back these writes of Claude's: the server says the book changed, and everything on screen is asked for again. */
  const undo = async (toolUseIds: string[]) => {
    try {
      await request("undoAgent", { toolUseIds })
    } catch (e) {
      toast.error("Claude's changes were not taken back", { description: e instanceof Error ? e.message : String(e) })
    }
  }

  // opened: the place to write takes the keys
  useEffect(() => {
    input.current?.focus()
  }, [])

  const submit = () => {
    const text = draft.trim()
    if (!text || signedOut) return
    send(text, place())
    setDraft("")
  }

  const status = conversationStatus({ working, asking: asks.length })
  // what is drawn to the column's width, when it has one
  const fit = column ? cn("mx-auto w-full", column) : undefined

  return (
    <>
      {head ? head({ title, status, actions }) : (
        <ConversationHeader title={title} status={status}>
          {actions}
        </ConversationHeader>
      )}
      <ConversationLog className="min-h-0 flex-1" contentClassName={fit}>
        {/* nothing said yet: a few ways to begin, in the middle of the conversation's height; one chosen is put in the
            place to write, to be changed or sent */}
        {items.length === 0 && !working && (
          <MessageScrollerItem className="my-auto">
            <ConversationStart
              onStart={(text) => {
                setDraft(text)
                input.current?.focus()
              }}
            />
          </MessageScrollerItem>
        )}
        <ConversationView
          conversation={conversation ?? emptyConversation}
          working={working}
          asks={asks}
          changes={writes}
          onAnswer={answer}
          onUndo={(toolUseIds) => void undo(toolUseIds)}
          sending={sending}
        />
        {error && (
          <MessageScrollerItem>
            <div role="alert" className="text-xs text-destructive">{error}</div>
          </MessageScrollerItem>
        )}
      </ConversationLog>
      {signedOut && (
        <div data-sign-in role="status" className={cn("flex shrink-0 items-center gap-3 border-t bg-muted/50 px-3 py-2.5 text-xs", fit)}>
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="font-medium">Claude is not signed in</span>
            <span className="text-muted-foreground">
              {opened ? "Sign in in the Terminal window that opened, then come back here." : "Sign in to Claude Code with your Claude account to talk with Claude."}
            </span>
          </div>
          <Button size="xs" className="shrink-0" onClick={() => void signIn()}>Sign in</Button>
        </div>
      )}
      {/* the plan's limit, as it nears and once it is reached: seen before a message is sent, until it is closed */}
      {limit && limit.status !== "allowed" && limitKey !== dismissedLimit && (
        <div className={cn("shrink-0 px-3 pt-3", fit)}>
          <UsageLimit limit={limit} now={now} onDismiss={() => setDismissedLimit(limitKey)} />
        </div>
      )}
      {/* part of the conversation not saved: of the whole conversation, as the limit is */}
      {conversation?.lost && writesLostSaid(conversation.lost) && (
        <div className={cn("shrink-0 px-3 pt-3", fit)}>
          <WritesLost lost={conversation.lost} />
        </div>
      )}
      {/* no line above it: the conversation fades into it (shadcn's scroller does, at its end) */}
      <div className={cn("shrink-0 p-3 pt-1", fit)}>
        <PromptInput
          inputRef={input}
          value={draft}
          onChange={setDraft}
          onSubmit={submit}
          onStop={stop}
          working={working}
          disabled={signedOut}
          // how much of the context and the plan is used; and compacting, which is Claude Code's own /compact (a command,
          // so no note of where the translator is goes with it)
          leading={
            choice && (
              <ModelEffort
                models={models ?? []}
                model={choice.model}
                effort={choice.effort}
                onModel={(model) => choose({ model, effort: choice.effort })}
                onEffort={(effort) => choose({ model: choice.model, effort })}
                onOpenChange={setChoosing}
                disabled={signedOut}
              />
            )
          }
          usage={<UsageCard convId={convId} canCompact={items.length > 0 && !working && !signedOut} onCompact={() => send("/compact", null)} />}
        />
      </div>
      {auth?.method === "apiKey" && <p data-api-key className={cn("shrink-0 px-3 pb-2 text-[11px] text-muted-foreground", fit)}>Claude is used with an API key here: billed by use.</p>}
    </>
  )
}
