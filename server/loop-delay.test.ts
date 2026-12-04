import assert from "node:assert/strict"
import { setTimeout as wait } from "node:timers/promises"
import { test } from "node:test"

import { watchLoopDelay } from "./loop-delay.ts"

test("what holds the server up is said: how long work waited, at most", async () => {
  const said: string[] = []
  const loop = watchLoopDelay({ say: (line) => said.push(line) })
  await wait(30)
  // the thread held for 150 ms, as a long query would
  const until = Date.now() + 150
  while (Date.now() < until);
  await wait(30)
  loop.stop()
  assert.equal(said.length, 1)
  const longest = Number(said[0]!.match(/at most (\d+) ms/)?.[1])
  assert.ok(longest >= 130, said[0])
  // stopped, it says nothing more
  loop.report()
  assert.equal(said.length, 1)
})
