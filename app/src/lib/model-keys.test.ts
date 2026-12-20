// The keys that choose Claude's model and effort, and the effort each press of ⇧⌘/ goes to.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { modelKey, nextEffort, type KeyPress } from "./model-keys.ts"

const press = (code: string, more: Partial<KeyPress> = {}): KeyPress => ({ code, metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, ...more })

describe("the model's keys", () => {
  test("⌃⌘1 to ⌃⌘9 are the models as offered, in order", () => {
    assert.deepEqual(modelKey(press("Digit1", { ctrlKey: true })), { kind: "model", index: 0 })
    assert.deepEqual(modelKey(press("Digit4", { ctrlKey: true })), { kind: "model", index: 3 })
    assert.deepEqual(modelKey(press("Digit9", { ctrlKey: true })), { kind: "model", index: 8 })
  })

  test("⇧⌘/ is the next effort — the key where / is, whatever it types (? with Shift, or anything in another layout)", () => {
    assert.deepEqual(modelKey(press("Slash", { shiftKey: true })), { kind: "effort" })
  })

  test("other keys, and these keys held otherwise, are not the model's", () => {
    for (const other of [
      press("Digit1"), // ⌘1
      press("Digit0", { ctrlKey: true }), // ⌃⌘0: no model 0
      press("Numpad1", { ctrlKey: true }),
      press("Digit1", { ctrlKey: true, shiftKey: true }),
      press("Digit1", { ctrlKey: true, altKey: true }),
      press("Digit1", { metaKey: false, ctrlKey: true }), // ⌃1: Mission Control's
      press("Slash"), // ⌘/
      press("Slash", { shiftKey: true, ctrlKey: true }),
      press("Slash", { shiftKey: true, metaKey: false }),
      press("KeyL"), // ⌘L opens the panel
    ])
      assert.equal(modelKey(other), null, JSON.stringify(other))
  })
})

describe("the next effort", () => {
  test("up a step, of those the model can run at, and round to the lowest after the highest", () => {
    const all = ["low", "medium", "high", "xhigh", "max"] as const
    assert.equal(nextEffort(all, "low"), "medium")
    assert.equal(nextEffort(all, "xhigh"), "max")
    assert.equal(nextEffort(all, "max"), "low")
    assert.equal(nextEffort(["low", "medium", "high"], "high"), "low")
  })
  test("one the model cannot run at goes to its lowest; a model that takes no effort keeps it", () => {
    assert.equal(nextEffort(["low", "medium", "high"], "max"), "low")
    assert.equal(nextEffort([], "medium"), "medium")
  })
})
