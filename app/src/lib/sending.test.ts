// What is shown as sent until Claude Code says it back.
import assert from "node:assert/strict"
import { test } from "node:test"

import { afterMessage, afterSnapshot } from "./sending.ts"

const a = { uuid: "a", text: "하나" }
const b = { uuid: "b", text: "둘" }

test("said back, it is the conversation's: the rest are still being sent", () => {
  assert.deepEqual(afterMessage([a, b], { type: "user", uuid: "a", message: { content: "하나" } }), [b])
})

test("what else Claude Code says, or another message's echo, leaves them", () => {
  for (const other of [{ type: "assistant", uuid: "a" }, { type: "user", uuid: "c" }, { type: "user" }, null, "a"])
    assert.deepEqual(afterMessage([a, b], other), [a, b], JSON.stringify(other))
})

test("the conversation as it stands holds what was said back: that is no longer being sent", () => {
  assert.deepEqual(afterSnapshot([a, b], { items: [{ type: "user", uuid: "b", text: "둘" }] }), [a])
  assert.deepEqual(afterSnapshot([a], { items: [] }), [a])
})
