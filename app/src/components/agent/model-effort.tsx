import { ArrowDown01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useState } from "react"

import { InputGroupButton } from "@/components/ui/input-group"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"

/** How hard Claude thinks, as the SDK names the levels. */
export type Effort = "low" | "medium" | "high" | "xhigh" | "max"
const EFFORTS: Record<Effort, string> = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max" }
/** Effort as its step is short enough for a segment. */
const SHORT: Record<Effort, string> = { low: "Low", medium: "Med", high: "High", xhigh: "XHigh", max: "Max" }

/** A model Claude Code offers (its supportedModels()): what it is called, and the efforts it can be run at. */
export interface ModelChoice {
  value: string
  name: string
  efforts: Effort[]
}

/** What is chosen is marked one way throughout: a quiet ground, as a pressed toggle has it. Each its own rounded box,
 *  a hair apart (a toggle group with no spacing joins its items, rounding only the ends). */
const choice = "h-8 rounded-lg font-normal"

/** The model and the effort, in one button: the model in the type's own colour, the effort quieter beside it. It opens
 *  on the models, a list, and under them the effort as what it is — steps from low to high, one row (shadcn's toggle
 *  group), only those the model can run at. A popover, not a menu: a menu holds menu items, not a row of toggles.
 *  Choosing a model keeps it open, for the effort; choosing an effort closes it. */
export function ModelEffort({
  models,
  model,
  effort,
  onModel,
  onEffort,
  disabled = false,
}: {
  models: ModelChoice[]
  model: string
  effort: Effort
  onModel: (model: string) => void
  onEffort: (effort: Effort) => void
  disabled?: boolean
}) {
  const [open, setOpen] = useState(false)
  const chosen = models.find((m) => m.value === model)
  const efforts = chosen?.efforts.length ? chosen.efforts : [effort]
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<InputGroupButton size="sm" className="h-8 min-w-0 gap-1.5 rounded-full px-2 tracking-[-0.03em]" disabled={disabled} aria-label={`Model and effort: ${chosen?.name ?? model}, ${EFFORTS[effort]}`} />}>
        <span className="truncate text-foreground">{chosen?.name ?? model}</span>
        <span className="shrink-0 text-muted-foreground">{EFFORTS[effort]}</span>
        <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={2} className="shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="flex w-56 flex-col gap-1 p-1">
        <ToggleGroup aria-label="Model" orientation="vertical" spacing={0.5} className="w-full" value={[model]} onValueChange={(values) => values[0] && onModel(String(values[0]))}>
          {models.map((m) => (
            <ToggleGroupItem key={m.value} value={m.value} className={`${choice} w-full justify-start px-2.5`}>
              {m.name}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <ToggleGroup
          aria-label="Effort"
          spacing={0.5}
          className="w-full border-t pt-1"
          value={[effort]}
          onValueChange={(values) => {
            if (!values[0]) return
            onEffort(values[0] as Effort)
            setOpen(false)
          }}
        >
          {efforts.map((e) => (
            <ToggleGroupItem key={e} value={e} aria-label={EFFORTS[e]} title={EFFORTS[e]} className={`${choice} flex-1 px-0`}>
              {SHORT[e]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </PopoverContent>
    </Popover>
  )
}
