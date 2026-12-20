// How much a conversation's context and the plan's limits are used, read from what Claude Code answers (usage.test.ts).
// The one place that reads its usage answer, which the SDK names usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET:
// only the fields its types declare are read, each checked, and an answer of any other shape is none — the page then
// leaves the plan's limits out, and nothing else changes.
import { z } from "zod"

import type { ContextUsage, PlanUsage } from "../../shared/live-protocol.ts"

/** getContextUsage()'s answer, as far as it is read. */
const ContextAnswer = z.object({
  totalTokens: z.number(),
  rawMaxTokens: z.number(),
  categories: z.array(z.object({ id: z.string().optional(), name: z.string(), tokens: z.number(), kind: z.enum(["used", "free", "buffer", "deferred"]) })),
})

/** How much of the context window is used, and by what. Null for an answer of another shape. Measured as Claude Code
 *  measures it — against the window it compacts at (rawMaxTokens; maxTokens may be the model's whole window) — but not
 *  rounded, as its percentage is: the gauge and the words say one number, rounded only as it is written. */
export function contextFrom(answer: unknown): ContextUsage | null {
  const read = ContextAnswer.safeParse(answer)
  if (!read.success) return null
  const { totalTokens, rawMaxTokens, categories } = read.data
  return { used: totalTokens, max: rawMaxTokens, percent: rawMaxTokens > 0 ? (totalTokens * 100) / rawMaxTokens : 0, rows: categories.map((c) => ({ id: c.id ?? c.name, name: c.name, tokens: c.tokens, kind: c.kind })) }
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

/** The plan's limits as one answer says them: its windows, and each model's own week apart (`scoped`) — null when the
 *  answer does not say them, which is not that there are none. Claude Code leaves them out of an answer it gives from
 *  what it has kept rather than asked for (the SDK: "absent when nothing is known about them"; in its code, an
 *  answer "seeded" has no limits[] to make them from), as a Claude Code in the middle of a conversation answers;
 *  an empty list is that there are none. */
export interface Plan {
  windows: PlanUsage["windows"]
  scoped: PlanUsage["windows"] | null
}

/** How much of each of the plan's limits is used, named as Claude Code's own /usage names them. Null when the plan's
 *  limits do not apply (an API key) or are not known, or for an answer of another shape. */
export function planFrom(answer: unknown): Plan | null {
  const read = PlanAnswer.safeParse(answer)
  if (!read.success || !read.data.rate_limits_available || !read.data.rate_limits) return null
  const limits = read.data.rate_limits
  const windows: PlanUsage["windows"] = []
  const add = (to: PlanUsage["windows"], label: string, window: z.infer<typeof Window>) => {
    if (window?.utilization != null) to.push({ label, percent: window.utilization, resetsAt: window.resets_at })
  }
  add(windows, "Current session", limits.five_hour)
  add(windows, "Current week (all models)", limits.seven_day)
  add(windows, "Current week (Opus)", limits.seven_day_opus)
  add(windows, "Current week (Sonnet)", limits.seven_day_sonnet)
  if (!limits.model_scoped) return { windows, scoped: null }
  const scoped: PlanUsage["windows"] = []
  for (const model of limits.model_scoped) add(scoped, `Current week (${model.display_name})`, model)
  return { windows, scoped }
}

/** The plan's limits to show: an answer's windows, and each model's week as it says them — or, when it does not, as
 *  last known (`known`). None when there is nothing to show. */
export function planOf(plan: Plan, known: PlanUsage["windows"] | null): PlanUsage | null {
  const windows = [...plan.windows, ...(plan.scoped ?? known ?? [])]
  return windows.length ? { windows } : null
}
