// Which models the translator is offered, read from Claude Code's supportedModels(), and the effort a model is run at
// (models.test.ts).
import { z } from "zod"

import { EFFORTS, type Effort, type ModelChoice } from "../../shared/live-protocol.ts"

/** supportedModels()'s answer, as far as it is read. */
const Answer = z.array(
  z.object({
    value: z.string(),
    resolvedModel: z.string().optional(),
    displayName: z.string(),
    supportedEffortLevels: z.array(z.string()).optional(),
  }),
)

/** The models to offer, one a family: Claude Code's own rows for each family (opus, sonnet…, as /model lists them),
 *  each kept and run under the id it stands for (claude-opus-5-5), so that a conversation stays on the model it was
 *  given when a family moves on. Its "default" is one of them again, and is left out; so are the older models it
 *  lists by their ids. Should it name no family, every model it names is offered. Null for an answer of another
 *  shape. Measured 2026-12-05 (Claude Code 2.1.332): 14 rows — default, opus, fable, sonnet, haiku, then nine ids. */
export function modelsFrom(answer: unknown): ModelChoice[] | null {
  const read = Answer.safeParse(answer)
  if (!read.success) return null
  const rows = read.data.filter((row) => row.value !== "default")
  const families = rows.filter((row) => !row.value.startsWith("claude-") && row.resolvedModel)
  const offered: ModelChoice[] = []
  for (const row of families.length ? families : rows) {
    const value = row.resolvedModel ?? row.value
    if (offered.some((m) => m.value === value)) continue
    const efforts = EFFORTS.filter((e) => row.supportedEffortLevels?.includes(e))
    offered.push({ value, name: row.displayName, efforts })
  }
  return offered
}

/** The effort a model is run at, given the one chosen: that one, if the model can run at it; else the highest the model
 *  can that is below it, or its lowest. A model that takes no effort keeps what was chosen (Claude Code ignores it). */
export function fitEffort(efforts: readonly Effort[], chosen: Effort): Effort {
  if (!efforts.length || efforts.includes(chosen)) return chosen
  const rank = EFFORTS.indexOf(chosen)
  return [...efforts].reverse().find((e) => EFFORTS.indexOf(e) < rank) ?? efforts[0]!
}
