// Which models are offered, from what Claude Code's supportedModels() answered on 2026-12-05 (Claude Code 2.1.332),
// and the effort a model is run at.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { fitEffort, modelsFrom } from "./models.ts"

const ALL = ["low", "medium", "high", "xhigh", "max"]
const row = (value: string, resolvedModel: string, displayName: string, efforts?: string[]) => ({ value, resolvedModel, displayName, description: "…", ...(efforts && { supportedEffortLevels: efforts, supportsEffort: true }) })
/** The answer, row for row (descriptions left out). */
const ANSWERED = [
  row("default", "claude-opus-5-5", "Default (recommended)", ALL),
  row("opus", "claude-opus-5-5", "Opus 5.5", ALL),
  row("fable", "claude-fable-5-2", "Fable 5.2", ALL),
  row("sonnet", "claude-sonnet-5-5", "Sonnet 5.5", ALL),
  row("haiku", "claude-haiku-5-5", "Haiku 5.5", ALL),
  row("claude-fable-5-1", "claude-fable-5-1", "Fable 5.1", ALL),
  row("claude-haiku-4-5-20251001", "claude-haiku-4-5-20251001", "Haiku 4.5"),
  row("claude-sonnet-5", "claude-sonnet-5", "Sonnet 5", ALL),
  row("claude-opus-5", "claude-opus-5", "Opus 5", ALL),
  row("claude-fable-5", "claude-fable-5", "Fable 5", ALL),
  row("claude-opus-4-8", "claude-opus-4-8", "Opus 4.8", ALL),
  row("claude-opus-4-7", "claude-opus-4-7", "Opus 4.7", ALL),
  row("claude-opus-4-6", "claude-opus-4-6", "Opus 4.6", ["low", "medium", "high", "max"]),
  row("claude-sonnet-4-6", "claude-sonnet-4-6", "Sonnet 4.6", ["low", "medium", "high", "max"]),
]

describe("the models offered", () => {
  test("one a family, as /model lists them, each under the id it stands for; not the default again, nor the older ids", () => {
    assert.deepEqual(modelsFrom(ANSWERED), [
      { value: "claude-opus-5-5", name: "Opus 5.5", efforts: ALL },
      { value: "claude-fable-5-2", name: "Fable 5.2", efforts: ALL },
      { value: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ALL },
      { value: "claude-haiku-5-5", name: "Haiku 5.5", efforts: ALL },
    ])
  })

  test("its efforts in order, lowest first, and only those the SDK names", () => {
    const [model] = modelsFrom([row("opus", "claude-opus-4-6", "Opus 4.6", ["max", "low", "turbo", "high"])])!
    assert.deepEqual(model!.efforts, ["low", "high", "max"])
  })

  test("no family named: every model named is offered, once; none at all, nothing", () => {
    assert.deepEqual(modelsFrom(ANSWERED.slice(5, 8))?.map((m) => m.value), ["claude-fable-5-1", "claude-haiku-4-5-20251001", "claude-sonnet-5"])
    assert.deepEqual(modelsFrom(ANSWERED.slice(6, 7))![0]!.efforts, [], "Haiku 4.5 takes no effort")
    assert.deepEqual(modelsFrom([]), [])
  })

  test("an answer of another shape is none", () => {
    assert.equal(modelsFrom(null), null)
    assert.equal(modelsFrom([{ value: 3 }]), null)
  })
})

describe("the effort a model is run at", () => {
  test("the one chosen, if the model can run at it", () => {
    assert.equal(fitEffort(["low", "medium", "high", "xhigh", "max"], "xhigh"), "xhigh")
  })
  test("else the highest below it, or the model's lowest", () => {
    assert.equal(fitEffort(["low", "medium", "high", "max"], "xhigh"), "high")
    assert.equal(fitEffort(["medium", "high"], "low"), "medium")
  })
  test("a model that takes no effort keeps the one chosen", () => {
    assert.equal(fitEffort([], "max"), "max")
  })
})
