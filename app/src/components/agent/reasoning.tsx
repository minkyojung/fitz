import { AiBrain01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { ActivityRow } from "@/components/agent/activity-row"

/** Claude's thinking, as one line that opens on what it thought. `running`: still thinking; the line shimmers. */
export function Reasoning({ text, running = false }: { text: string; running?: boolean }) {
  const thought = text.trim()
  return (
    <ActivityRow
      data-item={running ? undefined : "thinking"}
      status={running ? "running" : undefined}
      icon={<HugeiconsIcon icon={AiBrain01Icon} strokeWidth={2} />}
      title={running ? "Thinking" : "Thought"}
    >
      {thought && <div className="whitespace-pre-wrap">{thought}</div>}
    </ActivityRow>
  )
}
