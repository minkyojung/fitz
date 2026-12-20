import { Undo02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { Message, MessageContent, MessageFooter } from "@/components/ui/message"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

/** What the translator said to Claude: on the right, in a quiet bubble. `onUndo`: the turn it began wrote what still
 *  stands, and this takes it back from here on — in the message's footer, as shadcn's message puts an undo, flush with
 *  the bubble's edge. */
export function UserMessage({ text, onUndo }: { text: string; onUndo?: () => void }) {
  return (
    <Message data-item="user" align="end">
      <MessageContent>
        <Bubble align="end" variant="muted">
          <BubbleContent className="break-keep whitespace-pre-wrap">{text}</BubbleContent>
        </Bubble>
        {onUndo && (
          <MessageFooter className="px-0">
            <Tooltip>
              <TooltipTrigger render={<Button variant="ghost" size="xs" className="text-muted-foreground" onClick={onUndo} />}>
                <HugeiconsIcon icon={Undo02Icon} strokeWidth={2} />
                Undo changes
              </TooltipTrigger>
              <TooltipContent side="bottom" align="end">Take back what Claude wrote from here on</TooltipContent>
            </Tooltip>
          </MessageFooter>
        )}
      </MessageContent>
    </Message>
  )
}
