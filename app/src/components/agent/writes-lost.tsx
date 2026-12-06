import { HardDriveIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { writesLostSaid, type WritesLost as Lost } from "@/lib/notices"

/** Part of the conversation that Claude Code could not save (system/session_writes_lost): shadcn's destructive alert,
 *  above the place to write as the plan's limit is — of the conversation as a whole, not of one message in it. Nothing
 *  when what was lost is Claude Code's own settings alone. */
export function WritesLost({ lost }: { lost: Lost }) {
  const said = writesLostSaid(lost)
  if (!said) return null
  return (
    <Alert variant="destructive" data-writes-lost>
      <HugeiconsIcon icon={HardDriveIcon} strokeWidth={2} />
      <AlertTitle>{said.title}</AlertTitle>
      <AlertDescription>{said.description}</AlertDescription>
    </Alert>
  )
}
