// How much is used, as the usage card writes it — the figures as Claude Code's own /context and /usage show them.
import assert from "node:assert/strict"
import { test } from "node:test"

import { resetsOn, share, tokensShort } from "./usage-format.ts"

test("tokens in thousands, to a tenth below a thousand thousand", () => {
  assert.deepEqual([0, 10, 35246, 686500, 999949, 1000000].map(tokensShort), ["0k", "0k", "35.2k", "686.5k", "999.9k", "1000k"])
})

test("a share of the window, to a tenth while it is under 10%", () => {
  assert.deepEqual(
    [3000, 8000, 33000, 280000, 670000].map((tokens) => share(tokens, 1000000)),
    ["0.3%", "0.8%", "3.3%", "28%", "67%"],
  )
  assert.equal(share(5, 0), "0%")
})

test("when a limit resets, in the person's own time", () => {
  // as Claude Code said it on 2026-12-05: 23:00 UTC is 8:00 the next morning in Seoul
  assert.equal(resetsOn("2026-12-06T23:00:00.778780+00:00", "Asia/Seoul"), "Dec 7, 8:00 AM")
  assert.equal(resetsOn("not a time", "Asia/Seoul"), "not a time")
})
