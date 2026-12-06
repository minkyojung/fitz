// What the header says of what Claude is doing.
import assert from "node:assert/strict"
import { test } from "node:test"

import { conversationStatus } from "./conversation-status.ts"

test("waiting for the translator over at work, at work over nothing", () => {
  assert.equal(conversationStatus({ working: true, asking: 1 }), "waiting")
  assert.equal(conversationStatus({ working: false, asking: 2 }), "waiting")
  assert.equal(conversationStatus({ working: true, asking: 0 }), "working")
  assert.equal(conversationStatus({ working: false, asking: 0 }), null)
})
