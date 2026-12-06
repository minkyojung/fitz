// Which models are offered, from what Claude Code's supportedModels() answers a Claude Code the app starts (fenced:
// session.ts) — measured 2026-12-06, Claude Code 2.1.332 — the name a model's id is said by, and the effort a model is
// run at.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { modelName } from "../../shared/model-name.ts"
import type { ModelChoice } from "../../shared/live-protocol.ts"
import { DEFAULT_CHOICE, type Choice } from "../../shared/protocol.ts"
import { fitEffort, modelsFrom, startingChoice } from "./models.ts"

const ALL = ["low", "medium", "high", "xhigh", "max"]
const row = (value: string, resolvedModel: string, displayName: string, efforts?: string[]) => ({ value, resolvedModel, displayName, description: "…", ...(efforts && { supportedEffortLevels: efforts, supportsEffort: true }) })
/** The answer, row for row (descriptions left out). */
const ANSWERED = [
  row("default", "claude-opus-5-5", "Default (recommended)", ALL),
  row("opus", "claude-opus-5-5", "Opus", ALL),
  row("claude-fable-5-2[1m]", "claude-fable-5-2", "Fable", ALL),
  row("sonnet", "claude-sonnet-5-5", "Sonnet", ALL),
  row("haiku", "claude-haiku-5-5", "Haiku", ALL),
]

describe("the models offered", () => {
  test("all Claude Code offers but its default, each named from its id, a family's under the id it stands for", () => {
    assert.deepEqual(modelsFrom(ANSWERED), [
      { value: "claude-opus-5-5", name: "Opus 5.5", efforts: ALL },
      // named by id: kept under it, with its mark — the long context it is offered with
      { value: "claude-fable-5-2[1m]", name: "Fable 5.2", efforts: ALL },
      { value: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ALL },
      { value: "claude-haiku-5-5", name: "Haiku 5.5", efforts: ALL },
    ])
  })

  test("each model once; its efforts in order, lowest first, and only those the SDK names; none, a model that takes none", () => {
    const offered = modelsFrom([row("opus", "claude-opus-4-6", "Opus", ["max", "low", "turbo", "high"]), row("claude-opus-4-6", "claude-opus-4-6", "Opus 4.6", ALL), row("claude-haiku-4-5-20251001", "claude-haiku-4-5-20251001", "Haiku 4.5")])!
    assert.deepEqual(offered.map((m) => [m.value, m.efforts]), [["claude-opus-4-6", ["low", "high", "max"]], ["claude-haiku-4-5-20251001", []]])
  })

  test("a model whose id is of no known shape keeps Claude Code's name for it", () => {
    assert.deepEqual(modelsFrom([row("best", "best-model", "Best")]), [{ value: "best-model", name: "Best", efforts: [] }])
  })

  test("an answer of another shape is none", () => {
    assert.equal(modelsFrom(null), null)
    assert.equal(modelsFrom([{ value: 3 }]), null)
    assert.deepEqual(modelsFrom([]), [])
  })
})

describe("a model's name, from its id", () => {
  test("its family and version, and no mark or date", () => {
    assert.deepEqual(
      ["claude-opus-5-5", "claude-fable-5-2[1m]", "claude-sonnet-5", "claude-haiku-4-5-20251001", "claude-opus-4-8"].map(modelName),
      ["Opus 5.5", "Fable 5.2", "Sonnet 5", "Haiku 4.5", "Opus 4.8"],
    )
  })
  test("an id of another shape is said as it is", () => {
    assert.deepEqual(["opus", "gpt-5", "claude-", ""].map(modelName), ["opus", "gpt-5", "claude-", ""])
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

describe("what a new conversation starts at", () => {
  const OFFERED: ModelChoice[] = [
    { value: "claude-opus-5-5", name: "Opus 5.5", efforts: ["low", "medium", "high", "xhigh", "max"] },
    { value: "claude-haiku-5-5", name: "Haiku 5.5", efforts: ["low", "medium", "high"] },
  ]
  const haikuHigh: Choice = { model: "claude-haiku-5-5", effort: "high" }
  const opusMax: Choice = { model: "claude-opus-5-5", effort: "max" }

  test("nothing chosen: the default", () => {
    assert.deepEqual(startingChoice({ lastChoice: null, newConversationChoice: null }, OFFERED), DEFAULT_CHOICE)
  })
  test("the one chosen last", () => {
    assert.deepEqual(startingChoice({ lastChoice: haikuHigh, newConversationChoice: null }, OFFERED), haikuHigh)
  })
  test("the one set in the settings, whatever was chosen last", () => {
    assert.deepEqual(startingChoice({ lastChoice: haikuHigh, newConversationChoice: opusMax }, OFFERED), opusMax)
  })
  test("its effort fitted to the model", () => {
    assert.deepEqual(startingChoice({ lastChoice: { model: "claude-haiku-5-5", effort: "max" }, newConversationChoice: null }, OFFERED), haikuHigh)
  })
  test("a model no longer offered: the default — the one set in the settings, or the one chosen last", () => {
    const gone: Choice = { model: "claude-opus-4-1", effort: "high" }
    assert.deepEqual(startingChoice({ lastChoice: null, newConversationChoice: gone }, OFFERED), DEFAULT_CHOICE)
    assert.deepEqual(startingChoice({ lastChoice: gone, newConversationChoice: null }, OFFERED), DEFAULT_CHOICE)
  })
  test("what is offered not known: the one wanted, as it is", () => {
    assert.deepEqual(startingChoice({ lastChoice: { model: "claude-haiku-5-5", effort: "max" }, newConversationChoice: null }, null), { model: "claude-haiku-5-5", effort: "max" })
  })
})
