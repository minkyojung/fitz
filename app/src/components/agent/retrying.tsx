import { Loading03Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import type { Retry } from "@shared/fold.ts"

import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker"
import { retrySaid } from "@/lib/limits"

/** A request that failed and is being tried again, at the end of the conversation while it is: shadcn's marker with a
 *  spinner, as its example has a status ("Compacting conversation"). It goes once anything more of the turn comes. */
export function Retrying({ retry }: { retry: Retry }) {
  return (
    <Marker role="status" data-live data-retry>
      <MarkerIcon>
        <HugeiconsIcon icon={Loading03Icon} strokeWidth={2} className="animate-spin" />
      </MarkerIcon>
      <MarkerContent className="shimmer">{retrySaid(retry)}</MarkerContent>
    </Marker>
  )
}
