import { Loading03Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import type * as React from "react"

import { Item, ItemActions, ItemContent, ItemMedia, ItemTitle } from "@/components/ui/item"
import type { ConversationStatus as Status } from "@/lib/conversation-status"

/** The conversation's name: cut short with an ellipsis, and said in full on hover, as the book's title is in the
 *  window's header. A conversation nothing has been said in has none yet. */
export function ConversationTitle({ title }: { title: string | null }) {
  if (!title) return <span className="truncate text-muted-foreground">New conversation</span>
  return (
    <span className="truncate" title={title} data-conversation-title>
      {title}
    </span>
  )
}

export const SAID = { working: "Claude is working", waiting: "Claude is waiting for your answer", idle: "Claude is idle" } as const

/** What Claude is doing, as a mark before the name rather than a word — as agents' own lists mark theirs: at work, the
 *  spinner the panel turns elsewhere (quiet, and turned by the compositor: one transform); waiting for the translator,
 *  a still amber dot, the one loud mark; at rest, a quiet grey dot — the place always filled, the name never moving.
 *  Said on hover; to assistive technology, what it is doing (at rest, nothing: it says so only when there is
 *  something to know), in a live region always there, so that what comes into it is heard. */
export function ConversationStatus({ status }: { status: Status }) {
  return (
    <span role="status" className="flex size-4 shrink-0 items-center justify-center" data-conversation-status={status ?? undefined} title={SAID[status ?? "idle"]}>
      {status === "working" && (
        // shadcn's spinner, as elsewhere: its own file does not compile with this hugeicons
        <HugeiconsIcon icon={Loading03Icon} strokeWidth={2} className="size-4 animate-spin text-muted-foreground motion-reduce:animate-none" aria-hidden />
      )}
      {status === "waiting" && <span className="size-2 rounded-full bg-amber-500" aria-hidden />}
      {status === null && <span className="size-2 rounded-full bg-muted-foreground/30" aria-hidden />}
      {status && <span className="sr-only">{SAID[status]}</span>}
    </span>
  )
}

/** The head of Claude's panel: which conversation this is and what Claude is doing in it, then what is done with
 *  conversations — one row of shadcn's item (its title, its actions), as tall as the window's header. No line under
 *  it: the conversation fades into it (conversation-log.tsx). */
export function ConversationHeader({ title, status, children }: { title: string | null; status: Status; children?: React.ReactNode }) {
  return (
    <Item size="xs" className="h-(--header-height) shrink-0 flex-nowrap gap-2 rounded-none border-0 py-0 pr-(--header-end) pl-3">
      {/* the item's media, first: where the eye starts */}
      <ItemMedia>
        <ConversationStatus status={status} />
      </ItemMedia>
      <ItemContent className="min-w-0">
        <ItemTitle className="max-w-full min-w-0">
          <ConversationTitle title={title} />
        </ItemTitle>
      </ItemContent>
      {children && <ItemActions className="gap-1">{children}</ItemActions>}
    </Item>
  )
}
