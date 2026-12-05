import { ArrowDown01Icon, Loading03Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import type { Item } from "@shared/fold.ts"

import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker"
import { formatDuration } from "@/lib/duration"

type Compact = Extract<Item, { type: "compact" }>

/** How a compaction went, in a line: how it was done, the tokens before and after, how long it took — what of it is known
 *  (read back from Claude Code's file, none of it is). */
function figures({ trigger, before, after, ms }: Compact): string {
  const said = [
    trigger === "auto" ? "Compacted as the conversation filled" : trigger === "manual" ? "Compacted when asked" : null,
    before !== null && after !== null ? `${before.toLocaleString("en")} → ${after.toLocaleString("en")} tokens` : null,
    ms !== null ? formatDuration(ms) : null,
  ]
  return said.filter(Boolean).join(" · ")
}

/** The summary as Claude Code wrote it, without the notes it leaves itself in it (<system-reminder>…). */
const shownSummary = (summary: string) => summary.replace(/<system-reminder>[\s\S]*?<\/system-reminder>\s*/g, "").trim()

/** Where Claude Code compacted the conversation — from here on, what came before is to Claude its summary — as shadcn's
 *  marker draws it: a separator across the conversation, as its own example has "Conversation compacted". It opens on
 *  the summary, so that the translator can see what Claude remembers. With no item, the compaction is under way. A
 *  compaction that failed is said as the panel says an error. */
export function Compaction({ item }: { item: Compact | null }) {
  if (!item)
    return (
      <Marker variant="separator" role="status" data-live>
        <MarkerIcon>
          {/* shadcn's spinner, as its marker example has it: its own file does not compile with this hugeicons */}
          <HugeiconsIcon icon={Loading03Icon} strokeWidth={2} className="animate-spin" />
        </MarkerIcon>
        <MarkerContent className="shimmer">Compacting conversation</MarkerContent>
      </Marker>
    )
  if (item.error)
    return (
      <Bubble variant="destructive" data-item="compact" role="alert">
        <BubbleContent>Couldn't compact the conversation: {item.error}</BubbleContent>
      </Bubble>
    )
  const said = figures(item)
  const line = (
    <>
      <MarkerIcon>
        <HugeiconsIcon icon={Tick02Icon} strokeWidth={2} />
      </MarkerIcon>
      Conversation compacted
    </>
  )
  if (!item.summary)
    return (
      <Marker variant="separator" data-item="compact" title={said || undefined}>
        <MarkerContent className="inline-flex items-center gap-1.5">{line}</MarkerContent>
      </Marker>
    )
  return (
    <Collapsible data-item="compact" className="flex flex-col gap-2">
      <Marker variant="separator">
        <MarkerContent>
          <CollapsibleTrigger className="group/compact inline-flex cursor-pointer items-center gap-1.5 rounded-md outline-none hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/30">
            {line}
            <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={2} className="size-3.5 transition-transform group-aria-expanded/compact:rotate-180" />
          </CollapsibleTrigger>
        </MarkerContent>
      </Marker>
      <CollapsibleContent className="flex flex-col gap-1.5">
        {said && <p className="text-xs text-muted-foreground">{said}</p>}
        <div className="max-h-64 overflow-auto rounded-xl bg-muted px-3 py-2.5 text-xs/relaxed whitespace-pre-wrap text-muted-foreground">{shownSummary(item.summary)}</div>
      </CollapsibleContent>
    </Collapsible>
  )
}
