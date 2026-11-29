import { ArrowUp02Icon, StopIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useEffect, useRef, useState } from "react"

import type { Item } from "@shared/fold.ts"

import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { useClaude } from "@/hooks/use-claude"
import { cn } from "@/lib/utils"

/** What a tool is, in a word or two. Names come as Claude Code knows them: mcp__fitz__read. */
const toolLabel = (name: string) => name.replace(/^mcp__fitz__/, "")

function ConversationItem({ item }: { item: Item }) {
  switch (item.type) {
    case "user":
      return <div data-item="user" className="ml-8 self-end rounded-2xl bg-muted px-3 py-2 whitespace-pre-wrap">{item.text}</div>
    case "text":
      return <div data-item="text" lang="ko" className="leading-relaxed break-keep whitespace-pre-wrap">{item.text}</div>
    case "thinking":
      return item.text ? <div data-item="thinking" className="line-clamp-2 text-xs text-muted-foreground italic">{item.text}</div> : null
    case "tool":
      return (
        <div data-item="tool" data-status={item.status} className="flex items-center gap-2 text-xs text-muted-foreground">
          <span className={cn("size-1.5 rounded-full", item.status === "running" ? "animate-pulse bg-primary" : item.status === "error" ? "bg-destructive" : "bg-border")} />
          <span>{toolLabel(item.name)}</span>
        </div>
      )
    case "turn":
      // a turn that simply ended says nothing; one that was stopped, or failed, says so
      return item.reason === "stopped" ? (
        <div data-item="turn" className="text-xs text-muted-foreground">Stopped</div>
      ) : item.isError ? (
        <div data-item="turn" role="alert" className="text-xs text-destructive">The turn ended with an error ({item.reason})</div>
      ) : null
  }
}

/** The conversation with Claude: what was said, what Claude is doing, and a place to write. */
export function ClaudePanel() {
  const { conversation, error, working, send, stop } = useClaude()
  const [draft, setDraft] = useState("")
  const end = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const items = conversation?.items ?? []
  const liveText = conversation?.live?.kind === "text" ? conversation.live.text : null

  // what is newest stays in view
  useEffect(() => {
    end.current?.scrollIntoView({ block: "end" })
  }, [items.length, liveText])
  // opened: the place to write takes the keys
  useEffect(() => {
    input.current?.focus()
  }, [])

  const submit = () => {
    const text = draft.trim()
    if (!text) return
    send(text)
    setDraft("")
  }

  return (
    <aside data-claude className="sticky top-0 flex h-svh w-96 shrink-0 flex-col text-sm">
      <div className="flex h-10 shrink-0 items-center border-b px-3 font-medium">Claude</div>
      <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-auto p-3">
        {items.length === 0 && !working && <p className="text-muted-foreground">Ask about a paragraph, a phrase, or the book.</p>}
        {items.map((item, i) => (
          <ConversationItem key={i} item={item} />
        ))}
        {liveText !== null && (
          <div data-live lang="ko" className="leading-relaxed break-keep whitespace-pre-wrap">{liveText}</div>
        )}
        {working && liveText === null && <div className="text-xs text-muted-foreground">Working…</div>}
        {error && <div role="alert" className="text-xs text-destructive">{error}</div>}
        <div ref={end} />
      </div>
      <div className="flex shrink-0 items-end gap-2 border-t p-3">
        <Textarea
          ref={input}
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
          <Button size="icon" aria-label="Send" disabled={!draft.trim()} onClick={submit}>
            <HugeiconsIcon icon={ArrowUp02Icon} strokeWidth={2} />
          </Button>
        )}
      </div>
    </aside>
  )
}
