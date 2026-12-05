import { Add01Icon, ArrowUp02Icon, Clock01Icon, StopIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import { emptyConversation } from "@shared/fold.ts"
import { WRITE_TOOLS, type Place } from "@shared/live-protocol.ts"
import type { AgentChange } from "@shared/protocol.ts"

import { ConversationView } from "@/components/agent/conversation-view"
import { UsageCard } from "@/components/agent/usage-card"
import { UsageLimit } from "@/components/agent/usage-limit"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Textarea } from "@/components/ui/textarea"
import { request } from "@/data/api"
import { chooseConversation, useClaude, useConversations, windowConversation } from "@/hooks/use-claude"
import { useClaudeAuth } from "@/hooks/use-claude-auth"
import { useLoad } from "@/hooks/use-load"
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
      <PopoverTrigger render={<Button variant="ghost" size="icon-sm" className="app-no-drag" aria-label="Conversations" title="Conversations" />}>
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
              className="flex items-baseline gap-2 rounded-lg px-2 py-1.5 text-left text-sm outline-none hover:bg-muted focus-visible:bg-muted aria-[current=true]:bg-muted"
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

/** Claude, beside the book: this window's conversation, a way to begin another, and the ones from before. */
export function ClaudePanel({ changes, place }: {
  /** Counts the book's changes: a new number asks again which of Claude's writes stand. */
  changes: number
  /** Where in the book the translator is now, said to Claude with what they send; null when nowhere. */
  place: () => Place | null
}) {
  const [convId, setConvId] = useState(windowConversation)
  return (
    <aside data-claude className="flex h-full flex-col text-sm">
      <div className="flex h-(--header-height) shrink-0 items-center gap-1 border-b pr-1 pl-3 font-medium">
        <span className="flex-1">Claude</span>
        <ConversationList current={convId} onPick={(id) => setConvId(chooseConversation(id))} />
        <Button variant="ghost" size="icon-sm" className="app-no-drag" aria-label="New conversation" title="New conversation" onClick={() => setConvId(chooseConversation(crypto.randomUUID()))}>
          <HugeiconsIcon icon={Add01Icon} strokeWidth={2} />
        </Button>
      </div>
      <Thread key={convId} convId={convId} changes={changes} place={place} />
    </aside>
  )
}

/** One conversation: what was said, what Claude is doing, and a place to write. */
function Thread({ convId, changes, place }: { convId: string; changes: number; place: () => Place | null }) {
  const { conversation, asks, error, working, send, stop, answer } = useClaude(convId)
  const items = conversation?.items ?? []
  // asked after as the panel opens, and again after each turn that ended for want of a sign-in
  const { auth, signIn, opened } = useClaudeAuth(items.filter((item) => item.type === "turn" && SIGN_IN_ERRORS.has(item.reason)).length)
  // signed out, nothing is sent: what is sent then is refused, and the refusal kept in the conversation's file for good
  const signedOut = auth?.loggedIn === false
  const [draft, setDraft] = useState("")
  // what the plan's limit is said from: when it resets is said again as time passes
  const now = useNow()
  const end = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)

  // Claude's writes in this conversation, and which of their changes still stand in the book
  const wrote = items.flatMap((item) => (item.type === "tool" && WRITE_TOOLS.includes(item.name) && item.status === "done" ? [item.id] : []))
  const loaded = useLoad(wrote.join(" "), (signal) => (wrote.length ? request("agentChanges", { toolUseIds: wrote }, signal) : Promise.resolve(NO_CHANGES)), changes)
  const made = loaded.status === "ready" ? loaded.data : NO_CHANGES
  const writes = {
    standing: new Set(made.filter((change) => !change.undone).map((change) => change.toolUseId)),
    undone: new Set(made.filter((change) => change.undone).map((change) => change.toolUseId)),
  }
  /** Take back these writes of Claude's: the server says the book changed, and everything on screen is asked for again. */
  const undo = async (toolUseIds: string[]) => {
    try {
      await request("undoAgent", { toolUseIds })
    } catch (e) {
      toast.error("Claude's changes were not taken back", { description: e instanceof Error ? e.message : String(e) })
    }
  }

  // what is newest stays in view — a verdict too, which comes to the last item once it is there
  const newest = items.at(-1)
  const liveText = conversation?.live?.text
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" })
  }, [newest, liveText, asks.length])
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

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
        {items.length === 0 && !working && <p className="text-muted-foreground">Ask about a paragraph, a phrase, or the book.</p>}
        <ConversationView
          conversation={conversation ?? emptyConversation}
          working={working}
          asks={asks}
          changes={writes}
          onAnswer={answer}
          onUndo={(toolUseIds) => void undo(toolUseIds)}
        />
        {error && <div role="alert" className="text-xs text-destructive">{error}</div>}
        <div ref={end} />
      </div>
      {signedOut && (
        <div data-sign-in role="status" className="flex shrink-0 items-center gap-3 border-t bg-muted/50 px-3 py-2.5 text-xs">
          <div className="flex min-w-0 flex-1 flex-col gap-0.5">
            <span className="font-medium">Claude is not signed in</span>
            <span className="text-muted-foreground">
              {opened ? "Sign in in the Terminal window that opened, then come back here." : "Sign in to Claude Code with your Claude account to talk with Claude."}
            </span>
          </div>
          <Button size="xs" className="shrink-0" onClick={() => void signIn()}>Sign in</Button>
        </div>
      )}
      {/* the plan's limit, as it nears and once it is reached: seen before a message is sent */}
      {conversation?.limit && conversation.limit.status !== "allowed" && (
        <div className="shrink-0 px-3 pt-3">
          <UsageLimit limit={conversation.limit} now={now} />
        </div>
      )}
      <div className="flex shrink-0 items-end gap-2 border-t p-3">
        <Textarea
          ref={input}
          disabled={signedOut}
          aria-label="Message Claude"
          placeholder="Message Claude"
          rows={2}
          className="max-h-40 min-h-0 resize-none"
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            // Enter sends; Shift+Enter is a new line; while a syllable is being composed, Enter is the input method's
            if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
            event.preventDefault()
            submit()
          }}
        />
        {/* how much of the context and the plan is used; and compacting, which is Claude Code's own /compact (a command,
            so no note of where the translator is goes with it) */}
        <UsageCard convId={convId} canCompact={items.length > 0 && !working && !signedOut} onCompact={() => send("/compact", null)} />
        {working ? (
          <Button variant="outline" size="icon" aria-label="Stop" onClick={stop}>
            <HugeiconsIcon icon={StopIcon} strokeWidth={2} />
          </Button>
        ) : (
          <Button size="icon" aria-label="Send" disabled={!draft.trim() || signedOut} onClick={submit}>
            <HugeiconsIcon icon={ArrowUp02Icon} strokeWidth={2} />
          </Button>
        )}
      </div>
      {auth?.method === "apiKey" && <p data-api-key className="shrink-0 px-3 pb-2 text-[11px] text-muted-foreground">Claude is used with an API key here: billed by use.</p>}
    </>
  )
}
