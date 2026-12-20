import { Alert02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import type { Ask } from "@shared/live-protocol.ts"

import { askLabel, WriteShown } from "@/components/agent/write-preview"
import { What } from "@/components/turn-verdict"
import { Button } from "@/components/ui/button"
import { Item, ItemActions, ItemContent, ItemFooter } from "@/components/ui/item"

export type Decision = "allow" | "always" | "deny"

/** A write Claude asks to make, in the conversation where its tool call is: what it would do, what the checks would
 *  find in it, and the translator's answer. A question, not something done, so it is an item and not a line of the trace
 *  (shadcn's tool approval). Once answered it goes, and the tool's line takes its place. */
export function WriteApproval({ ask, onAnswer }: { ask: Ask; onAnswer: (decision: Decision) => void }) {
  return (
    <Item data-ask role="group" aria-label={askLabel(ask.preview)} variant="outline" size="sm">
      <ItemContent className="min-w-0 gap-2">
        <WriteShown tool={ask.tool} preview={ask.preview} />
        {ask.findings && (
          <div data-findings className="flex gap-1.5 text-xs text-destructive">
            <HugeiconsIcon icon={Alert02Icon} strokeWidth={2} className="mt-0.5 size-3 shrink-0" />
            <ul className="flex min-w-0 flex-col gap-0.5">
              {ask.findings.map((failure, i) => <li key={i}><What failure={failure} /></li>)}
            </ul>
          </div>
        )}
      </ItemContent>
      <ItemFooter className="justify-end">
        <ItemActions>
          <Button size="sm" variant="ghost" onClick={() => onAnswer("deny")}>Deny</Button>
          <Button size="sm" variant="outline" onClick={() => onAnswer("always")}>Always allow</Button>
          <Button size="sm" onClick={() => onAnswer("allow")}>Allow</Button>
        </ItemActions>
      </ItemFooter>
    </Item>
  )
}
