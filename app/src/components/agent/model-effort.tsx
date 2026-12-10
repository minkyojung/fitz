import { ArrowDown01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useState } from "react"

import type { Effort, ModelChoice } from "@shared/live-protocol.ts"
import { modelName } from "@shared/model-name.ts"

import { InputGroupButton } from "@/components/ui/input-group"
import { Kbd } from "@/components/ui/kbd"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"

/** Each effort as it is said. */
export const EFFORT_NAMES: Record<Effort, string> = { low: "Low", medium: "Medium", high: "High", xhigh: "Extra high", max: "Max" }
/** Effort as its step is short enough for a segment. */
const SHORT: Record<Effort, string> = { low: "Low", medium: "Med", high: "High", xhigh: "XHigh", max: "Max" }

/** What is chosen is marked one way throughout: a quiet ground, as a pressed toggle has it. Each its own rounded box,
 *  a hair apart (a toggle group with no spacing joins its items, rounding only the ends), its corners the popover's less
 *  the popover's padding (p-1), so that the two curves run side by side. */
export const choice = "h-8 rounded-[calc(var(--radius-3xl)-var(--spacing))] font-normal"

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
  onOpenChange,
  disabled = false,
}: {
  /** The models offered; the chosen one alone (all its efforts open) while they are not known. */
  models: ModelChoice[]
  model: string
  effort: Effort
  onModel: (model: string) => void
  onEffort: (effort: Effort) => void
  /** Told as it opens and closes: what is offered is asked for as it opens. */
  onOpenChange?: (open: boolean) => void
  disabled?: boolean
}) {
  const [open, setOpenState] = useState(false)
  const setOpen = (next: boolean) => {
    setOpenState(next)
    onOpenChange?.(next)
  }
  const chosen = models.find((m) => m.value === model) ?? { value: model, name: modelName(model), efforts: Object.keys(EFFORT_NAMES) as Effort[] }
  const list = models.some((m) => m.value === model) ? models : [chosen, ...models]
  const efforts = chosen.efforts.length ? chosen.efforts : [effort]
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<InputGroupButton size="sm" className="h-8 min-w-0 gap-1.5 rounded-full px-2 tracking-[-0.03em]" disabled={disabled} aria-label={`Model and effort: ${chosen.name}, ${EFFORT_NAMES[effort]}`} title="Model ⌃⌘1–9 · Effort ⇧⌘/" />}>
        <span className="truncate text-foreground">{chosen.name}</span>
        <span className="shrink-0 text-muted-foreground">{EFFORT_NAMES[effort]}</span>
        <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={2} className="shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="flex w-56 flex-col gap-1 p-1">
        <ToggleGroup aria-label="Model" orientation="vertical" spacing={0.5} className="w-full" value={[model]} onValueChange={(values) => values[0] && onModel(String(values[0]))}>
          {list.map((m) => {
            // ⌃⌘1… are the models as offered (model-keys.ts): a chosen one not offered has no key
            const n = models.indexOf(m) + 1
            const key = n >= 1 && n <= 9 ? n : null
            return (
              <ToggleGroupItem key={m.value} value={m.value} aria-keyshortcuts={key ? `Control+Meta+${key}` : undefined} className={`${choice} w-full justify-between px-2.5`}>
                {m.name}
                {/* on the chosen row's ground, the key's own would vanish: it takes the popover's */}
                {key && <Kbd aria-hidden className="font-normal group-aria-pressed/toggle:bg-background">⌃⌘{key}</Kbd>}
              </ToggleGroupItem>
            )
          })}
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
            <ToggleGroupItem key={e} value={e} aria-label={EFFORT_NAMES[e]} title={EFFORT_NAMES[e]} className={`${choice} flex-1 px-0`}>
              {SHORT[e]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </PopoverContent>
    </Popover>
  )
}
