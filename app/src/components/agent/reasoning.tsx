import { AiBrain01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { ActivityRow } from "@/components/agent/activity-row"
import { formatDuration } from "@/lib/duration"

/** Claude's thinking, as one line that opens on what it thought. `running`: still thinking; the line shimmers, and says
 *  about how many tokens it has thought so far (`tokens`: Claude Code's estimate, said only while it thinks). Done, it
 *  says how long it took (`ms`: from what came before it to its end, as Claude Code's own times have it) — as shadcn's
 *  reasoning says "Thought for N seconds", in the line's quieter half, as the turn's end says its time. */
export function Reasoning({ text, running = false, tokens = null, ms = null }: { text: string; running?: boolean; tokens?: number | null; ms?: number | null }) {
  const thought = text.trim()
  const said = running ? (tokens !== null ? `~${tokens.toLocaleString("en")} tokens` : null) : ms !== null ? formatDuration(ms) : null
  return (
    <ActivityRow
      data-item={running ? undefined : "thinking"}
      status={running ? "running" : undefined}
      icon={<HugeiconsIcon icon={AiBrain01Icon} strokeWidth={2} />}
      title={running ? "Thinking" : "Thought"}
      description={said && <span className="tabular-nums">{said}</span>}
    >
      {thought && <div className="whitespace-pre-wrap">{thought}</div>}
    </ActivityRow>
  )
}
