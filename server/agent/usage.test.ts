// What is read of Claude Code's answers on how much is used. The answers are in the shape Claude Code gave on
// 2026-12-05 (SDK 0.3.332), its fields the SDK does not declare among them; the figures are made up.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { contextFrom, planFrom, planOf } from "./usage.ts"

describe("the context's use", () => {
  test("in all, and by what fills it", () => {
    const answer = {
      totalTokens: 35246, maxTokens: 1000000, rawMaxTokens: 1000000, percentage: 4, model: "claude-haiku-5-5", gridRows: [], memoryFiles: [], mcpTools: [], agents: [],
      categories: [
        { id: "mcp_tools", name: "MCP tools", tokens: 32957, color: "cyan", kind: "used" },
        { id: "messages", name: "Messages", tokens: 1522, color: "purple", kind: "used" },
        { id: "autocompact_buffer", name: "Autocompact buffer", tokens: 33000, color: "gray", kind: "buffer" },
        // a row from a CLI that predates the ids is named by its name
        { name: "Free space", tokens: 931754, color: "gray", kind: "free" },
      ],
    }
    assert.deepEqual(contextFrom(answer), {
      used: 35246,
      max: 1000000,
      percent: 3.5246,
      rows: [
        { id: "mcp_tools", name: "MCP tools", tokens: 32957, kind: "used" },
        { id: "messages", name: "Messages", tokens: 1522, kind: "used" },
        { id: "autocompact_buffer", name: "Autocompact buffer", tokens: 33000, kind: "buffer" },
        { id: "Free space", name: "Free space", tokens: 931754, kind: "free" },
      ],
    })
  })

  test("measured as Claude Code measures it, against the window it compacts at, and not rounded: one number for the gauge and the words", () => {
    // a model of a million tokens compacting at 200K: its percentage is 35246 / 200000, rounded
    const answer = { totalTokens: 35246, maxTokens: 1000000, rawMaxTokens: 200000, percentage: 18, categories: [] }
    assert.deepEqual(contextFrom(answer), { used: 35246, max: 200000, percent: 17.623, rows: [] })
  })

  test("an answer of another shape is none", () => {
    assert.equal(contextFrom(null), null)
    assert.equal(contextFrom({ totalTokens: "35k" }), null)
    assert.equal(contextFrom({ totalTokens: 1, maxTokens: 2, percentage: 3, categories: [{ name: "x", tokens: 1, kind: "spare" }] }), null)
  })
})

describe("the plan's limits", () => {
  const window = (utilization: number | null) => ({ utilization, resets_at: "2026-12-06T23:00:00.778780+00:00", utilization_precise: utilization, limit_dollars: null, used_dollars: null, remaining_dollars: null, locked_reason: null })
  const answer = (rateLimits: Record<string, unknown> | null, available = true) => ({
    session: { total_cost_usd: 0, total_api_duration_ms: 0, total_duration_ms: 0, total_lines_added: 0, total_lines_removed: 0, model_usage: {} },
    subscription_type: "max",
    rate_limits_available: available,
    rate_limits: rateLimits,
    behaviors: null,
  })

  test("each window that says how much is used, named as /usage names it, the session first and each model's week last", () => {
    const said = answer({
      five_hour: window(12), seven_day: window(28), seven_day_oauth_apps: null, seven_day_opus: null, seven_day_sonnet: window(null), cinder_cove: null,
      model_scoped: [{ display_name: "Fable", utilization: 40, resets_at: "2026-12-06T22:59:59.880428+00:00" }],
      extra_usage: { is_enabled: false }, limits: [{ kind: "weekly_all", group: "weekly", percent: 28, severity: "normal", is_active: false }],
    })
    const fable = { label: "Current week (Fable)", percent: 40, resetsAt: "2026-12-06T22:59:59.880428+00:00" }
    const read = planFrom(said)!
    assert.deepEqual(read, {
      windows: [
        { label: "Current session", percent: 12, resetsAt: "2026-12-06T23:00:00.778780+00:00" },
        { label: "Current week (all models)", percent: 28, resetsAt: "2026-12-06T23:00:00.778780+00:00" },
      ],
      scoped: [fable],
    })
    assert.deepEqual(planOf(read, null)!.windows.map((w) => w.label), ["Current session", "Current week (all models)", "Current week (Fable)"])
  })

  test("each model's week not said is not known — not none: it is shown as last known; said empty, there are none", () => {
    const fable = { label: "Current week (Fable)", percent: 58, resetsAt: "2026-12-06T22:59:59+00:00" }
    // as a Claude Code in the middle of a conversation answers: from what it has kept, no model_scoped
    const kept = planFrom(answer({ five_hour: null, seven_day: window(49) }))!
    assert.equal(kept.scoped, null)
    assert.deepEqual(planOf(kept, [fable])!.windows.map((w) => w.label), ["Current week (all models)", "Current week (Fable)"])
    assert.deepEqual(planOf(kept, null)!.windows.map((w) => w.label), ["Current week (all models)"])
    // said, and empty: none, whatever was known
    const none = planFrom(answer({ seven_day: window(49), model_scoped: [] }))!
    assert.deepEqual(none.scoped, [])
    assert.deepEqual(planOf(none, [fable])!.windows.map((w) => w.label), ["Current week (all models)"])
  })

  test("none where the plan's limits do not apply, are not known, or the answer has another shape", () => {
    assert.equal(planFrom(answer(null, false)), null)
    assert.equal(planOf(planFrom(answer({ five_hour: null, seven_day: null }))!, null), null)
    assert.equal(planFrom(answer({ seven_day: { utilization: "28%", resets_at: null } })), null)
    assert.equal(planFrom({ renamed: true }), null)
  })
})
