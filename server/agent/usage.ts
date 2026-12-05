// How much a conversation's context and the plan's limits are used, read from what Claude Code answers (usage.test.ts).
// The one place that reads its usage answer, which the SDK names usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET:
// only the fields its types declare are read, each checked, and an answer of any other shape is none — the page then
// leaves the plan's limits out, and nothing else changes.
import { z } from "zod"

import type { ContextUsage, PlanUsage } from "../../shared/live-protocol.ts"

/** getContextUsage()'s answer, as far as it is read. */
const ContextAnswer = z.object({
  totalTokens: z.number(),
  maxTokens: z.number(),
  percentage: z.number(),
  categories: z.array(z.object({ id: z.string().optional(), name: z.string(), tokens: z.number(), kind: z.enum(["used", "free", "buffer", "deferred"]) })),
})

/** How much of the context window is used, and by what. Null for an answer of another shape. */
export function contextFrom(answer: unknown): ContextUsage | null {
  const read = ContextAnswer.safeParse(answer)
  if (!read.success) return null
  const { totalTokens, maxTokens, percentage, categories } = read.data
  return { used: totalTokens, max: maxTokens, percent: percentage, rows: categories.map((c) => ({ id: c.id ?? c.name, name: c.name, tokens: c.tokens, kind: c.kind })) }
}

const Window = z.object({ utilization: z.number().nullable(), resets_at: z.string().nullable() }).nullable().optional()
/** The usage answer, as far as it is read: the windows its types declare. */
const PlanAnswer = z.object({
  rate_limits_available: z.boolean(),
  rate_limits: z
    .object({
      five_hour: Window,
      seven_day: Window,
      seven_day_opus: Window,
      seven_day_sonnet: Window,
      model_scoped: z.array(z.object({ display_name: z.string(), utilization: z.number().nullable(), resets_at: z.string().nullable() })).optional(),
    })
    .nullable(),
})

/** How much of each of the plan's limits is used, named as Claude Code's own /usage names them. Null when the plan's
 *  limits do not apply (an API key) or are not known, or for an answer of another shape. */
export function planFrom(answer: unknown): PlanUsage | null {
  const read = PlanAnswer.safeParse(answer)
  if (!read.success || !read.data.rate_limits_available || !read.data.rate_limits) return null
  const limits = read.data.rate_limits
  const windows: PlanUsage["windows"] = []
  const add = (label: string, window: z.infer<typeof Window>) => {
    if (window?.utilization != null) windows.push({ label, percent: window.utilization, resetsAt: window.resets_at })
  }
  add("Current session", limits.five_hour)
  add("Current week (all models)", limits.seven_day)
  add("Current week (Opus)", limits.seven_day_opus)
  add("Current week (Sonnet)", limits.seven_day_sonnet)
  for (const scoped of limits.model_scoped ?? []) add(`Current week (${scoped.display_name})`, scoped)
  return windows.length ? { windows } : null
}
