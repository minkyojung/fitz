// The keys that choose, in a memo being written, what it is about and whom it is for: the model's keys (model-keys.ts),
// read as the memo's.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { KeyPress } from "./model-keys.ts"
import { memoKey } from "./memo-keys.ts"

const KINDS = ["meaning", "fact", "wording"] as const
const press = (code: string, more: Partial<KeyPress> = {}): KeyPress => ({ code, metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, ...more })

describe("a memo's keys", () => {
  test("⌃⌘1, ⌃⌘2, ⌃⌘3 are its kinds, in order; ⌃⌘ and a digit past them is none", () => {
    assert.deepEqual(memoKey(press("Digit1", { ctrlKey: true }), KINDS), { kind: "meaning" })
    assert.deepEqual(memoKey(press("Digit2", { ctrlKey: true }), KINDS), { kind: "fact" })
    assert.deepEqual(memoKey(press("Digit3", { ctrlKey: true }), KINDS), { kind: "wording" })
    assert.equal(memoKey(press("Digit4", { ctrlKey: true }), KINDS), null)
  })

  test("⇧⌘/ turns it from external to internal and back, as it turns the model's effort", () => {
    assert.deepEqual(memoKey(press("Slash", { shiftKey: true }), KINDS), { audience: "toggle" })
  })

  test("other keys are not the memo's", () => {
    for (const p of [press("Digit1"), press("KeyA", { ctrlKey: true }), press("Slash"), press("Digit1", { ctrlKey: true, altKey: true }), press("Digit1", { ctrlKey: true, metaKey: false })])
      assert.equal(memoKey(p, KINDS), null, JSON.stringify(p))
  })
})
