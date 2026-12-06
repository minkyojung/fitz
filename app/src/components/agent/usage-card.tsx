import { useState } from "react"

import type { ContextUsage, PlanUsage } from "@shared/live-protocol.ts"

import { UsageGauge } from "@/components/agent/usage-gauge"
import { Button } from "@/components/ui/button"
import { InputGroupButton } from "@/components/ui/input-group"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Progress } from "@/components/ui/progress"
import { useUsage } from "@/hooks/use-usage"
import { resetsOn, share, tokensShort } from "@/lib/usage-format"

/** A bar as thin as the card's type: shadcn's progress, its track made small. */
const bar = "[&_[data-slot=progress-track]]:h-1.5"

/** The context's use: in all, then each thing that fills it, the room kept for compacting, the space left — as Claude
 *  Code's own /context lists them. */
function ContextPart({ context }: { context: ContextUsage }) {
  const rows = context.rows.filter((row) => row.tokens > 0 && row.kind !== "deferred")
  return (
    <section className="flex flex-col gap-2" aria-label="Context">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-medium">Context</h3>
        <span className="text-xs text-muted-foreground tabular-nums">
          {tokensShort(context.used)} / {tokensShort(context.max)}
        </span>
      </div>
      <Progress value={context.percent} aria-label="Context used" className={bar} />
      <ul className="flex flex-col gap-1 text-xs text-muted-foreground">
        {rows.map((row) => (
          <li key={row.id} className="flex justify-between gap-3">
            <span>{row.name}</span>
            <span className="text-foreground tabular-nums">{share(row.tokens, context.max)}</span>
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The plan's limits: each window, how much of it is used, when it resets — as /usage lists them. */
function PlanPart({ plan }: { plan: PlanUsage }) {
  return (
    <section className="flex flex-col gap-3" aria-label="Plan usage">
      <h3 className="font-medium">Plan usage</h3>
      {plan.windows.map((window) => (
        <div key={window.label} className="flex flex-col gap-1.5">
          <div className="flex justify-between gap-3 text-xs">
            <span>{window.label}</span>
            <span className="tabular-nums">{Math.round(window.percent)}%</span>
          </div>
          <Progress value={window.percent} aria-label={`${window.label} used`} className={bar} />
          {window.resetsAt && <span className="text-xs text-muted-foreground">Resets {resetsOn(window.resetsAt)}</span>}
        </div>
      ))}
    </section>
  )
}

/** What the usage card holds, as Octave's has it: the context's use, the plan's limits, and a way to compact the
 *  conversation. `usage` undefined: not answered yet. The context is known only while the conversation's Claude Code
 *  runs; the plan's limits only once one has said them (and never with an API key). */
export function UsageDetails({
  usage,
  onCompact,
  canCompact,
}: {
  usage: { context: ContextUsage | null; plan: PlanUsage | null } | undefined
  onCompact: () => void
  canCompact: boolean
}) {
  return (
    <div className="flex flex-col gap-4 text-sm">
      {usage === undefined ? (
        <p className="text-xs text-muted-foreground">Asking Claude Code…</p>
      ) : usage.context ? (
        <ContextPart context={usage.context} />
      ) : (
        <p className="text-xs text-muted-foreground">How much of the context is used is known while Claude is at work in this conversation: send it a message.</p>
      )}
      {usage?.plan && <PlanPart plan={usage.plan} />}
      <Button variant="outline" size="sm" disabled={!canCompact} onClick={onCompact}>
        Compact the conversation
      </Button>
    </div>
  )
}

/** The usage card, opened from the place to write's row, beside Send: shadcn's context pattern (a card over a bar), as a popover
 *  rather than its hover card — it holds a button, which a hover card is no place for. Asked for each time it opens,
 *  and after each turn: the button's own mark is a gauge of how full the context is (UsageGauge), amber and red as it
 *  nears the end, and says it and the plan's first limit on hover. */
export function UsageCard({ convId, onCompact, canCompact }: { convId: string; onCompact: () => void; canCompact: boolean }) {
  const [open, setOpen] = useState(false)
  const usage = useUsage(convId, open)
  const context = usage?.context?.percent ?? 0
  const week = usage?.plan?.windows[0]
  const said = ["Context and plan usage", usage?.context && `context ${share(usage.context.used, usage.context.max)}`, week && `${week.label.toLowerCase()} ${Math.round(week.percent)}%`].filter(Boolean).join(" · ")
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<InputGroupButton size="icon-sm" variant="ghost" className="rounded-full" aria-label="Context and plan usage" title={said} data-usage-gauge={Math.round(context)} />}>
        <UsageGauge percent={context} arc />
      </PopoverTrigger>
      <PopoverContent side="top" align="end" className="w-72">
        <UsageDetails
          usage={usage}
          canCompact={canCompact}
          onCompact={() => {
            setOpen(false)
            onCompact()
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
