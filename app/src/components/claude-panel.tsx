import { Add01Icon, ArrowUp02Icon, Clock01Icon, StopIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { Fragment, useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import type { Item } from "@shared/fold.ts"
import { WRITE_TOOLS, type Ask } from "@shared/live-protocol.ts"
import type { AgentChange } from "@shared/protocol.ts"

import { DiffWords } from "@/components/diff-words"
import { TurnVerdict } from "@/components/turn-verdict"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Textarea } from "@/components/ui/textarea"
import { request } from "@/data/api"
import { chooseConversation, useClaude, useConversations, windowConversation } from "@/hooks/use-claude"
import { useClaudeAuth } from "@/hooks/use-claude-auth"
import { useLoad } from "@/hooks/use-load"
import { cn } from "@/lib/utils"

/** What a tool is, in a word or two. Names come as Claude Code knows them: mcp__fitz__read. */
const toolLabel = (name: string) => name.replace(/^mcp__fitz__/, "")

const NO_CHANGES: AgentChange[] = []
/** Claude Code's errors of a sign-in: the panel asks after it again. */
const SIGN_IN_ERRORS = new Set(["authentication_failed", "oauth_org_not_allowed"])
/** What a turn that ended on Claude Code's own error says (its codes as the SDK names them), in the translator's terms:
 *  what happened, and what to do. One not named here says its code. */
const ERRORS: Record<string, string> = {
  authentication_failed: "Claude is not signed in: nothing was sent to it.",
  oauth_org_not_allowed: "Claude's account may not be used here: sign in with another.",
  billing_error: "Claude's account has a billing problem: see claude.ai.",
  account_on_hold: "Claude's account is on hold: see claude.ai.",
  verification_required: "Claude's account needs verifying: see claude.ai.",
  rate_limit: "Claude's usage limit is reached: try again later.",
  overloaded: "Claude is overloaded just now: try again in a moment.",
  server_error: "Claude had a problem on its side: try again.",
  max_output_tokens: "Claude's answer was too long and was cut short.",
}

/** What Claude asks to do with each tool that writes. */
const ASKS: Record<Ask["tool"], string> = {
  set_translation: "Write the translation of",
  edit_translation: "Change words in the translation of",
  set_glossary_term: "Set the glossary's form for",
  add_translator_note: "Add a translator's note to",
  set_note: "Write a note of",
}
/** A term's forms as one line: the agreed form, then the others accepted. */
const formsOf = ({ translation, aliases }: { translation: string; aliases: string }) => (aliases ? `${translation || "—"} (also ${aliases})` : translation || "—")

/** What a write would do, as the card shows it: by what it writes. */
function WriteShown({ tool, preview }: Pick<Ask, "tool" | "preview">) {
  switch (preview.kind) {
    case "translation": {
      const { segmentId, before, after, status, demoted } = preview
      return (
        <>
          <div className="text-xs font-medium">
            {ASKS[tool]} ¶{segmentId}?{demoted && <span className="font-normal text-muted-foreground"> It is {status}, and becomes a draft.</span>}
          </div>
          <p data-diff lang="ko" className="reading text-sm/relaxed">
            {/* a first translation is all new: shown as it is, not as one long insertion */}
            {before ? <DiffWords before={before} after={after} /> : after}
          </p>
        </>
      )
    }
    case "note": {
      const { segmentId, noteId, noteKind, quote, source, before, after } = preview
      const what = noteId === null ? ASKS[tool] : noteKind === "author" ? "Translate the author's note on" : "Change the translator's note on"
      return (
        <>
          <div className="text-xs font-medium">
            {what} ¶{segmentId}?{quote && <span className="font-normal text-muted-foreground"> At “<span lang="ko">{quote}</span>”.</span>}
          </div>
          {source && <p data-source lang="en" className="reading text-[13px] text-muted-foreground">{source}</p>}
          <p data-diff lang="ko" className="reading text-sm/relaxed">
            {before ? <DiffWords before={before} after={after} /> : after}
          </p>
        </>
      )
    }
    case "term": {
      const { term, before, after } = preview
      return (
        <>
          <div className="text-xs font-medium">
            {before ? <>{ASKS[tool]} <span lang="en">“{term}”</span>?</> : <>Add <span lang="en">“{term}”</span> to the glossary?</>}
            {before && before.kind !== after.kind && <span className="font-normal text-muted-foreground"> It names {after.kind}, not {before.kind}.</span>}
          </div>
          {/* a term is short: its forms side by side, the old struck out, read at a glance */}
          <p data-diff lang="ko" className="text-sm">
            {before ? (
              <>
                <del className="text-muted-foreground">{formsOf(before)}</del> → <ins className="no-underline">{formsOf(after)}</ins>
              </>
            ) : (
              formsOf(after)
            )}
          </p>
        </>
      )
    }
  }
}

/** What the card is said to be, to a screen reader. */
const askLabel = (preview: Ask["preview"]) =>
  preview.kind === "term" ? `Claude asks to set the glossary's “${preview.term}”` : preview.kind === "note" ? `Claude asks to write a note of ¶${preview.segmentId}` : `Claude asks to write ¶${preview.segmentId}`

/** A write Claude asks to make: what it would do, and the translator's answer. */
function AskCard({ ask, onAnswer }: { ask: Ask; onAnswer: (decision: "allow" | "always" | "deny") => void }) {
  return (
    <div data-ask role="group" aria-label={askLabel(ask.preview)} className="flex flex-col gap-2 rounded-2xl border p-3">
      <WriteShown tool={ask.tool} preview={ask.preview} />
      <div className="flex flex-wrap gap-2">
        <Button size="sm" onClick={() => onAnswer("allow")}>Allow</Button>
        <Button size="sm" variant="outline" onClick={() => onAnswer("always")}>Always allow</Button>
        <Button size="sm" variant="ghost" onClick={() => onAnswer("deny")}>Deny</Button>
      </div>
    </div>
  )
}

function ConversationItem({ item, undone }: { item: Item; /** A write whose change was taken back. */ undone: boolean }) {
  switch (item.type) {
    case "user":
      return <div data-item="user" className="ml-8 self-end rounded-2xl bg-muted px-3 py-2 whitespace-pre-wrap">{item.text}</div>
    case "text":
      return <div data-item="text" lang="ko" className="leading-relaxed break-keep whitespace-pre-wrap">{item.text}</div>
    case "thinking":
      return item.text ? <div data-item="thinking" className="line-clamp-2 text-xs text-muted-foreground italic">{item.text}</div> : null
    case "tool":
      return (
        <div data-item="tool" data-status={item.status} data-undone={undone || undefined} className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className={cn("size-1.5 rounded-full", item.status === "running" ? "animate-pulse bg-primary" : item.status === "error" ? "bg-destructive" : "bg-border")} />
          <span className={cn(undone && "line-through")}>{toolLabel(item.name)}</span>
          {undone && <span>undone</span>}
        </div>
      )
    case "turn":
      // a turn that simply ended says nothing; one that was stopped, or failed, says so
      return item.reason === "stopped" ? (
        <div data-item="turn" className="text-xs text-muted-foreground">Stopped</div>
      ) : item.isError ? (
        <div data-item="turn" role="alert" className="text-xs text-destructive">{ERRORS[item.reason] ?? `The turn ended with an error (${item.reason})`}</div>
      ) : null
  }
}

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
export function ClaudePanel({ changes }: {
  /** Counts the book's changes: a new number asks again which of Claude's writes stand. */
  changes: number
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
      <Thread key={convId} convId={convId} changes={changes} />
    </aside>
  )
}

/** One conversation: what was said, what Claude is doing, and a place to write. */
function Thread({ convId, changes }: { convId: string; changes: number }) {
  const { conversation, asks, error, working, send, stop, answer } = useClaude(convId)
  const items = conversation?.items ?? []
  // asked after as the panel opens, and again after each turn that ended for want of a sign-in
  const { auth, signIn, opened } = useClaudeAuth(items.filter((item) => item.type === "turn" && SIGN_IN_ERRORS.has(item.reason)).length)
  // signed out, nothing is sent: what is sent then is refused, and the refusal kept in the conversation's file for good
  const signedOut = auth?.loggedIn === false
  const [draft, setDraft] = useState("")
  const end = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const liveText = conversation?.live?.kind === "text" ? conversation.live.text : null

  // Claude's writes in this conversation, and which of their changes still stand in the book
  const wrote = items.flatMap((item) => (item.type === "tool" && WRITE_TOOLS.includes(item.name) && item.status === "done" ? [item.id] : []))
  const loaded = useLoad(wrote.join(" "), (signal) => (wrote.length ? request("agentChanges", { toolUseIds: wrote }, signal) : Promise.resolve(NO_CHANGES)), changes)
  const made = loaded.status === "ready" ? loaded.data : NO_CHANGES
  const undone = new Set(made.filter((change) => change.undone).map((change) => change.toolUseId))
  const standing = new Set(made.filter((change) => !change.undone).map((change) => change.toolUseId))
  /** The writes still standing from the item at `from` on: what "Undo from here" takes back. */
  const standingFrom = (from: number) => items.slice(from).flatMap((item) => (item.type === "tool" && standing.has(item.id) ? [item.id] : []))
  /** Whether the turn that begins at `at` wrote something that still stands. */
  const turnWrote = (at: number) => {
    const next = items.findIndex((item, i) => i > at && item.type === "user")
    return items.slice(at, next === -1 ? undefined : next).some((item) => item.type === "tool" && standing.has(item.id))
  }
  /** Whether the turn that ends at `at` wrote, and all it wrote was taken back: its verdict is on what is in the book no
   *  more. (A turn from before this app has no changes known here, and keeps its verdict.) */
  const turnUndone = (at: number) => {
    const begun = items.findLastIndex((item, i) => i < at && item.type === "turn")
    const writes = items.slice(begun + 1, at).flatMap((item) => (item.type === "tool" ? [item.id] : []))
    return writes.some((id) => undone.has(id)) && !writes.some((id) => standing.has(id))
  }
  const undoFrom = async (from: number) => {
    try {
      // the server says the book changed, and everything on screen is asked for again
      await request("undoAgent", { toolUseIds: standingFrom(from) })
    } catch (e) {
      toast.error("Claude's changes were not taken back", { description: e instanceof Error ? e.message : String(e) })
    }
  }

  // what is newest stays in view — a verdict too, which comes to the last item once it is there
  const newest = items.at(-1)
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
    send(text)
    setDraft("")
  }

  return (
    <>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
        {items.length === 0 && !working && <p className="text-muted-foreground">Ask about a paragraph, a phrase, or the book.</p>}
        {items.map((item, i) => (
          <Fragment key={i}>
            <ConversationItem item={item} undone={item.type === "tool" && undone.has(item.id)} />
            {item.type === "turn" && item.checks && !turnUndone(i) && <TurnVerdict checks={item.checks} />}
            {item.type === "user" && !working && turnWrote(i) && (
              <Button variant="ghost" size="xs" className="-mt-2 self-end text-muted-foreground" onClick={() => void undoFrom(i)}>
                Undo from here
              </Button>
            )}
          </Fragment>
        ))}
        {liveText !== null && (
          <div data-live lang="ko" className="leading-relaxed break-keep whitespace-pre-wrap">{liveText}</div>
        )}
        {asks.map((ask) => (
          <AskCard key={ask.toolUseId} ask={ask} onAnswer={(decision) => answer(ask.toolUseId, decision)} />
        ))}
        {working && liveText === null && asks.length === 0 && <div className="text-xs text-muted-foreground">Working…</div>}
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
