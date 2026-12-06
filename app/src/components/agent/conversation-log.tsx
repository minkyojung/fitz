import type * as React from "react"

import { MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerProvider, MessageScrollerViewport } from "@/components/ui/message-scroller"
import { cn } from "@/lib/utils"

/** Where a conversation scrolls, as shadcn's chat has it (its message scroller), between the panel's head and the
 *  place to write with no line to either: opened at the end; following what
 *  comes while the reader is at the end, and left where they are once they scroll up to read — with a button to go back
 *  down. Its children are rows (MessageScrollerItem): ConversationView's, and whatever the panel says beside them. */
export function ConversationLog({ className, contentClassName, children }: {
  className?: string
  /** Of what scrolls: how wide the conversation is drawn within it, where it is wider than the panel. */
  contentClassName?: string
  children: React.ReactNode
}) {
  return (
    <MessageScrollerProvider autoScroll>
      <MessageScroller className={className}>
        {/* what scrolls up goes under the panel's head fading, as it goes under the place to write (the viewport's
            own fade, at its end): no line between them. Over the content's own padding, so at the top it hides
            nothing. (shadcn's scroll-fade-t would replace the viewport's scroll-fade-b, not add to it.) */}
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-0 z-10 h-5 bg-linear-to-b from-background to-transparent" />
        {/* focusable, so that the keys scroll it, but never ringed: it is the panel's own body, not a control in it */}
        <MessageScrollerViewport className="outline-none">
          <MessageScrollerContent className={cn("gap-3 p-3 pt-5", contentClassName)}>{children}</MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>
  )
}
