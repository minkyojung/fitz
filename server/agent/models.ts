// Which models the translator is offered, read from Claude Code's supportedModels(), and the effort a model is run at
// (models.test.ts).
import { z } from "zod"

import { fitEffort } from "../../shared/effort.ts"
import { EFFORTS, type ModelChoice } from "../../shared/live-protocol.ts"
import { modelName } from "../../shared/model-name.ts"
import { DEFAULT_CHOICE, type Choice } from "../../shared/protocol.ts"

// the page fits an effort to a model as the server runs it: one rule, in shared/effort.ts
export { fitEffort }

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

/** What a new conversation starts at (docs/settings.md §2.2): the choice set in the settings, else the one the
 *  translator made last, else the default. One whose model is not offered — when what is offered is known — is not
 *  had: the default stands instead. Its effort is fitted to the model (fitEffort). */
export function startingChoice({ lastChoice, newConversationChoice }: { lastChoice: Choice | null; newConversationChoice: Choice | null }, offered: readonly ModelChoice[] | null): Choice {
  const wanted = newConversationChoice ?? lastChoice
  if (!wanted) return DEFAULT_CHOICE
  if (!offered) return wanted
  const model = offered.find((m) => m.value === wanted.model)
  return model ? { model: model.value, effort: fitEffort(model.efforts, wanted.effort) } : DEFAULT_CHOICE
}
