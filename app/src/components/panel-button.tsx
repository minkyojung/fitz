import { SidebarRightIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useEffect } from "react"

import { SAID } from "@/components/agent/conversation-header"
import { Button } from "@/components/ui/button"
import { useClaude } from "@/hooks/use-claude"
import { conversationStatus, type ConversationStatus } from "@/lib/conversation-status"

/** The window header's button for the panel beside the book, the left trigger's mirror image. While the panel is
 *  closed it says what Claude is doing — a dot at its corner, as shadcn's examples mark a button: grey and slowly
 *  pulsing at work, amber and still while Claude waits for the translator's answer, as the conversation's own head
 *  has it — and nothing at rest. `status` is null where the conversation's head is seen and says it itself. */
export function PanelButton({ status, open, disabled, onToggle }: {
  status: ConversationStatus
  open: boolean
  /** Nothing to show beside what is in the middle. */
  disabled: boolean
  onToggle: () => void
}) {
  const said = status ? SAID[status] : null
  return (
    <>
      <Button
        variant="ghost"
        size="icon-sm"
        className="app-no-drag relative text-muted-foreground aria-pressed:text-foreground"
        aria-label="Claude"
        title={disabled ? "Nothing to show beside the conversation" : (said ?? "Claude")}
        aria-pressed={open}
        disabled={disabled}
        onClick={onToggle}
      >
        <HugeiconsIcon icon={SidebarRightIcon} strokeWidth={2} />
        {status && (
          <span
            aria-hidden
            data-panel-status={status}
            className={
              status === "waiting"
                ? "absolute top-0.5 right-0.5 size-2 rounded-full bg-amber-500 ring-2 ring-background"
                : "absolute top-0.5 right-0.5 size-2 animate-pulse rounded-full bg-muted-foreground/70 ring-2 ring-background motion-reduce:animate-none"
            }
          />
        )}
      </Button>
      {/* heard as it changes, as the conversation's head is: the dot is only seen */}
      <span role="status" className="sr-only">{said}</span>
    </>
  )
}

/** Follows the conversation where it is not shown, and says what Claude is doing in it; draws nothing. Mounted only
 *  while that is wanted, and only for a conversation the server has (Chat's `known`): mounted again, it asks afresh. */
export function WatchConversation({ convId, onStatus }: { convId: string; onStatus: (status: ConversationStatus) => void }) {
  const { conversation, working, asks } = useClaude(convId, { create: false })
  // nothing is known until the server has given it
  const status = conversation ? conversationStatus({ working, asking: asks.length }) : null
  useEffect(() => {
    onStatus(status)
    return () => onStatus(null)
  }, [status, onStatus])
  return null
}
