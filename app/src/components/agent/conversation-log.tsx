import type * as React from "react"

import { MessageScroller, MessageScrollerButton, MessageScrollerContent, MessageScrollerProvider, MessageScrollerViewport } from "@/components/ui/message-scroller"

/** Where a conversation scrolls, as shadcn's chat has it (its message scroller): opened at the end; following what
 *  comes while the reader is at the end, and left where they are once they scroll up to read — with a button to go back
 *  down. Its children are rows (MessageScrollerItem): ConversationView's, and whatever the panel says beside them. */
export function ConversationLog({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <MessageScrollerProvider autoScroll>
      <MessageScroller className={className}>
        <MessageScrollerViewport>
          <MessageScrollerContent className="gap-3 p-3">{children}</MessageScrollerContent>
        </MessageScrollerViewport>
        <MessageScrollerButton />
      </MessageScroller>
    </MessageScrollerProvider>
  )
}
