import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Message, MessageContent } from "@/components/ui/message"

/** What the translator said to Claude: on the right, in a quiet bubble. */
export function UserMessage({ text }: { text: string }) {
  return (
    <Message data-item="user" align="end">
      <MessageContent>
        <Bubble align="end" variant="muted">
          <BubbleContent className="break-keep whitespace-pre-wrap">{text}</BubbleContent>
        </Bubble>
      </MessageContent>
    </Message>
  )
}
