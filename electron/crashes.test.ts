// Crashes counted over a stretch of time, for what is started again after one: the server, the window's page.
import assert from "node:assert/strict"
import { test } from "node:test"

import { crashCounter } from "./crashes.ts"

test("crashes are counted within the stretch of time, and forgotten past it", () => {
  let t = 0
  const crashes = crashCounter({ withinMs: 1000, now: () => t })
  assert.equal(crashes.count(), 1)
  t = 400
  assert.equal(crashes.count(), 2)
  t = 1000
  assert.equal(crashes.count(), 3, "the first is 1000 ms old: still within")
  t = 1401
  assert.equal(crashes.count(), 2, "the first two are older than 1000 ms")
  t = 5000
  assert.equal(crashes.count(), 1)
})
