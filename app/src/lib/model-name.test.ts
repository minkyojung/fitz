// A model's id as a person says it — the ids as Claude Code's supportedModels() named them on 2026-12-05.
import assert from "node:assert/strict"
import { test } from "node:test"

import { modelName } from "./model-name.ts"

test("a model's id, as its own name has it", () => {
  assert.deepEqual(
    ["claude-opus-5-5", "claude-fable-5-2", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-sonnet-5", "claude-haiku-4-5-20251001", "claude-opus-4-8"].map(modelName),
    ["Opus 5.5", "Fable 5.2", "Sonnet 5.5", "Haiku 5.5", "Sonnet 5", "Haiku 4.5", "Opus 4.8"],
  )
})

test("an id of another shape is said as it is", () => {
  assert.deepEqual(["opus", "gpt-5", "claude-", ""].map(modelName), ["opus", "gpt-5", "claude-", ""])
})
