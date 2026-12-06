// Which models the translator is offered, read from Claude Code's supportedModels(), and the effort a model is run at
// (models.test.ts).
import { z } from "zod"

import { EFFORTS, type Effort, type ModelChoice } from "../../shared/live-protocol.ts"
import { modelName } from "../../shared/model-name.ts"

/** supportedModels()'s answer, as far as it is read. */
const Answer = z.array(
  z.object({
    value: z.string(),
    resolvedModel: z.string().optional(),
    displayName: z.string(),
    supportedEffortLevels: z.array(z.string()).optional(),
  }),
)

/** The models to offer: every one Claude Code offers a Claude Code the app starts (fenced: session.ts), but its
 *  "default", which is one of them again; each once. One it names by family (opus) is kept and run under the id it
 *  stands for (claude-opus-5-5), so that a conversation stays on the model it was given when the family moves on; one
 *  it names by id is kept under that id, with its mark (claude-fable-5-2[1m]: the long context). Each is named from its
 *  id — Claude Code's names for them leave the version out. Null for an answer of another shape. Measured 2026-12-06
 *  (Claude Code 2.1.332, fenced): default, opus, claude-fable-5-2[1m], sonnet, haiku. */
export function modelsFrom(answer: unknown): ModelChoice[] | null {
  const read = Answer.safeParse(answer)
  if (!read.success) return null
  const offered: ModelChoice[] = []
  const seen = new Set<string>()
  for (const row of read.data) {
    if (row.value === "default") continue
    const resolved = row.resolvedModel ?? row.value
    if (seen.has(resolved)) continue
    seen.add(resolved)
    const value = row.value.startsWith("claude-") ? row.value : resolved
    const name = modelName(value) === value ? row.displayName : modelName(value)
    offered.push({ value, name, efforts: EFFORTS.filter((e) => row.supportedEffortLevels?.includes(e)) })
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
