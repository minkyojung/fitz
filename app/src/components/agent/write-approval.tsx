import type { Ask } from "@shared/live-protocol.ts"

import { askLabel, WriteShown } from "@/components/agent/write-preview"
import { Button } from "@/components/ui/button"
import { Item, ItemActions, ItemContent, ItemFooter } from "@/components/ui/item"

export type Decision = "allow" | "always" | "deny"

/** A write Claude asks to make, in the conversation where its tool call is: what it would do, and the translator's
 *  answer. A question, not something done, so it is an item and not a line of the trace (shadcn's tool approval). Once
 *  answered it goes, and the tool's line takes its place. */
export function WriteApproval({ ask, onAnswer }: { ask: Ask; onAnswer: (decision: Decision) => void }) {
  return (
    <Item data-ask role="group" aria-label={askLabel(ask.preview)} variant="outline" size="sm">
      <ItemContent className="min-w-0 gap-2">
        <WriteShown tool={ask.tool} preview={ask.preview} />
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
