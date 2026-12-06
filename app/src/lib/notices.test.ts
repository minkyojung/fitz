// A refusal, Claude Code's notices, and what it could not save, said for the panel.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import { refusalSaid, writesLostSaid } from "./notices.ts"

const name = (model: string) => ({ "claude-opus-5-5": "Opus 5.5", "claude-sonnet-5-5": "Sonnet 5.5" })[model] ?? model

describe("a refusal", () => {
  test("answered by another model: both named, and why, when the API said", () => {
    assert.deepEqual(refusalSaid({ model: "claude-opus-5-5", fallback: "claude-sonnet-5-5", explanation: null }, name), { title: "Opus 5.5 declined this · Sonnet 5.5 answered", description: null })
    assert.equal(refusalSaid({ model: "claude-opus-5-5", fallback: "claude-sonnet-5-5", explanation: " Policy. " }, name).description, "Policy.")
  })
  test("answered by none: said so, with why or what to do", () => {
    assert.deepEqual(refusalSaid({ model: "claude-opus-5-5", fallback: null, explanation: null }, name), { title: "Claude declined to answer this", description: "Try asking another way." })
    assert.equal(refusalSaid({ model: "claude-opus-5-5", fallback: null, explanation: "  " }, name).description, "Try asking another way.")
    assert.equal(refusalSaid({ model: "claude-opus-5-5", fallback: null, explanation: "Policy." }, name).description, "Policy.")
  })
})

describe("what could not be saved", () => {
  test("the conversation: why, and what it means", () => {
    assert.deepEqual(writesLostSaid({ code: "ENOSPC", lost: ["transcript", "global_config"] }), { title: "Part of this conversation was not saved", description: "The disk is full. Opened again, the conversation may be missing what was said last." })
    assert.match(writesLostSaid({ code: "EDQUOT", lost: ["transcript"] })!.description, /^The disk quota is used up\./)
    assert.match(writesLostSaid({ code: "EIO", lost: ["transcript"] })!.description, /^It could not be written \(EIO\)\./)
  })
  test("Claude Code's own settings alone: nothing to say", () => {
    assert.equal(writesLostSaid({ code: "ENOSPC", lost: ["global_config"] }), null)
  })
})
