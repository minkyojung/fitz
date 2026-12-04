import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Button } from "@/components/ui/button"
import { Message, MessageContent, MessageFooter } from "@/components/ui/message"

/** What the translator said to Claude: on the right, in a quiet bubble. `onUndo`: the turn it began wrote what still
 *  stands, and this takes it back from here on — in the message's footer, as shadcn's message puts an undo. */
export function UserMessage({ text, onUndo }: { text: string; onUndo?: () => void }) {
  return (
    <Message data-item="user" align="end">
      <MessageContent>
        <Bubble align="end" variant="muted">
          <BubbleContent className="break-keep whitespace-pre-wrap">{text}</BubbleContent>
        </Bubble>
        {onUndo && (
          <MessageFooter>
            <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={onUndo}>
              Undo from here
            </Button>
          </MessageFooter>
        )}
      </MessageContent>
    </Message>
  )
}
