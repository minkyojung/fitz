import { Bubble, BubbleContent } from "@/components/ui/bubble"

/** Claude's words: unframed, the panel's whole width, inside Claude's message. `live`: still being written. Said in
 *  Korean, so lines break between words, not inside them. */
export function AssistantText({ text, live = false }: { text: string; live?: boolean }) {
  return (
    <Bubble variant="ghost" data-item={live ? undefined : "text"} data-live={live || undefined}>
      <BubbleContent lang="ko" className="break-keep whitespace-pre-wrap">{text}</BubbleContent>
    </Bubble>
  )
}
