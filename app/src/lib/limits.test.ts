// The plan's limit and a request tried again, as the panel says them.
import assert from "node:assert/strict"
import { test } from "node:test"

import type { Limit } from "@shared/fold.ts"

import { limitName, limitSaid, resetsWhen, retrySaid } from "./limits.ts"

// Friday 2026-12-04 14:00 in Seoul, as seconds since 1970
const NOW = Date.UTC(2026, 11, 4, 5, 0) / 1000
const SEOUL = "Asia/Seoul"
const limit = (more: Partial<Limit>): Limit => ({ status: "allowed_warning", window: "five_hour", resetsAt: NOW + 3 * 3600, utilization: 0.8, ...more })

test("which limit, as a person says it", () => {
  assert.deepEqual(
    ["five_hour", "seven_day", "seven_day_overage_included", "seven_day_opus", "seven_day_sonnet", "overage", null, "newer_window"].map(limitName),
    ["5-hour limit", "weekly limit", "weekly limit", "weekly Opus limit", "weekly Sonnet limit", "extra usage limit", "usage limit", "usage limit"],
  )
})

test("when it resets, in the person's own time: the hour within a day, the day after", () => {
  assert.equal(resetsWhen(NOW + 3 * 3600, NOW, SEOUL), "at 5:00 PM")
  assert.equal(resetsWhen(NOW + 23 * 3600, NOW, SEOUL), "at 1:00 PM")
  // the recording's figure: 32.6 hours on — the next day, Saturday
  assert.equal(resetsWhen(NOW + 117_457, NOW, SEOUL), "Sat at 10:37 PM")
  assert.equal(resetsWhen(NOW - 60, NOW, SEOUL), "now")
})

test("nothing is said while the limit allows; a warning as it nears, with how much is used when that was said", () => {
  assert.equal(limitSaid(null, NOW), null)
  assert.equal(limitSaid(limit({ status: "allowed" }), NOW), null)
  assert.deepEqual(limitSaid(limit({}), NOW, SEOUL), { reached: false, title: "80% of your 5-hour limit used", description: "It resets at 5:00 PM." })
  assert.deepEqual(limitSaid(limit({ utilization: null, window: "seven_day", resetsAt: null }), NOW, SEOUL), { reached: false, title: "Nearing your weekly limit", description: null })
})

test("reached: said so, and when Claude can be used again", () => {
  assert.deepEqual(limitSaid(limit({ status: "rejected" }), NOW, SEOUL), { reached: true, title: "5-hour limit reached", description: "Claude can be used again at 5:00 PM." })
  assert.deepEqual(limitSaid(limit({ status: "rejected", resetsAt: null, window: null }), NOW, SEOUL), { reached: true, title: "Usage limit reached", description: "Claude can be used again once it resets." })
})

test("a request tried again: why, and which try of how many", () => {
  assert.equal(retrySaid({ attempt: 2, max: 10, delayMs: 4000, error: "overloaded" }), "Claude is overloaded · retrying (2 of 10)")
  assert.equal(retrySaid({ attempt: 1, max: 10, delayMs: 500, error: "unknown" }), "The request failed · retrying (1 of 10)")
  assert.equal(retrySaid({ attempt: 3, max: 0, delayMs: 500, error: null }), "The request failed · retrying")
})
