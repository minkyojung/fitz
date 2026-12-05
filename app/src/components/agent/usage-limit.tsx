import { Alert02Icon, HourglassIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import type { Limit } from "@shared/fold.ts"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { limitSaid } from "@/lib/limits"

/** The plan's limit, when there is something to say of it: as it nears, and once it is reached — shadcn's alert, the
 *  destructive one when Claude cannot be used until it resets. Above the place to write, where it is seen before a
 *  message is sent. `now` (seconds since 1970) is the moment the reset is said from. */
export function UsageLimit({ limit, now }: { limit: Limit | null; now: number }) {
  const said = limitSaid(limit, now)
  if (!said) return null
  return (
    <Alert variant={said.reached ? "destructive" : "default"} data-limit={said.reached ? "reached" : "nearing"}>
      <HugeiconsIcon icon={said.reached ? Alert02Icon : HourglassIcon} strokeWidth={2} />
      <AlertTitle>{said.title}</AlertTitle>
      {said.description && <AlertDescription>{said.description}</AlertDescription>}
    </Alert>
  )
}
