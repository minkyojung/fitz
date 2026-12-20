import { Exchange01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { modelName } from "@shared/model-name.ts"

import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker"
import { refusalSaid, type Refusal as Declined } from "@/lib/notices"

/** A model that declined to answer, where its answer would have been. Answered by another in its place: a quiet line
 *  before that answer, as shadcn's marker says a status in a conversation. Answered by none: in a destructive bubble,
 *  as the panel says a turn's error — nothing else will be said in its place. */
export function Refusal({ refusal }: { refusal: Declined }) {
  const { title, description } = refusalSaid(refusal, modelName)
  if (refusal.fallback)
    return (
      // with the API's words under it, two lines: the icon stays by the first
      <Marker data-item="refusal" data-fallback className="items-start">
        <MarkerIcon className="mt-0.5">
          <HugeiconsIcon icon={Exchange01Icon} strokeWidth={2} />
        </MarkerIcon>
        <MarkerContent>
          {title}
          {description && <span className="block">{description}</span>}
        </MarkerContent>
      </Marker>
    )
  return (
    <Bubble variant="destructive" data-item="refusal" role="alert">
      <BubbleContent>
        <span className="block font-medium">{title}</span>
        {description && <span className="block">{description}</span>}
      </BubbleContent>
    </Bubble>
  )
}
