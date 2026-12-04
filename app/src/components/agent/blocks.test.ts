// How the assistant panel lays out a conversation: which things go in one of Claude's messages, which go in one trace,
// and where a write waiting for the translator's answer is asked.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { Item } from "@shared/fold.ts"
import type { Ask } from "@shared/live-protocol.ts"

import { blocksOf, type Block } from "./blocks.ts"

const user = (text: string): Item => ({ type: "user", uuid: text, text })
const said = (text: string): Item => ({ type: "text", text })
const thought = (text: string): Item => ({ type: "thinking", text })
const tool = (id: string, status: "running" | "done" | "error" = "done"): Item => ({ type: "tool", id, name: "mcp__fitz__read", input: {}, status, result: null })
const turn: Item = { type: "turn", userUuid: null, reason: "completed", isError: false, ms: 1000, cost: null, checks: null }
const ask = (toolUseId: string): Ask => ({ toolUseId, tool: "set_translation", preview: { kind: "translation", segmentId: 5, before: "", after: "번역", status: "untranslated", demoted: false } })

/** A layout in brief: u:what was said, then each message's runs — t:words, a[...]:a trace of t(hinking) and tool ids
 *  (… for thinking still being written), ?id: a write asked about. */
const brief = (blocks: Block[]) =>
  blocks.map((block) =>
    block.type === "user"
      ? `u:${block.text}`
      : block.runs
          .map((run) =>
            run.type === "text"
              ? `t:${run.text}${run.live ? "…" : ""}`
              : run.type === "approval"
                ? `?${run.ask.toolUseId}`
                : `a[${[...run.steps.map((s) => (s.type === "tool" ? s.id : "t")), ...(run.thinking === null ? [] : ["…"])].join(",")}]`,
          )
          .join(" "),
  )

describe("blocksOf", () => {
  test("each thing said, then Claude's message: thinking and tools in one trace, words apart", () => {
    const items = [user("q1"), thought("x"), tool("r1"), tool("r2"), said("answer"), turn, user("q2"), said("again"), turn]
    assert.deepEqual(brief(blocksOf(items, null, false)), ["u:q1", "a[t,r1,r2] t:answer", "u:q2", "t:again"])
  })

  test("words between tools end one trace and begin another", () => {
    const items = [user("q"), thought("x"), tool("r1"), said("reading on"), tool("r2"), thought("y"), said("done"), turn]
    assert.deepEqual(brief(blocksOf(items, null, false)), ["u:q", "a[t,r1] t:reading on a[r2,t] t:done"])
  })

  test("empty words are not drawn, and a message with nothing in it is not either", () => {
    assert.deepEqual(brief(blocksOf([user("q"), said("  \n"), turn], null, false)), ["u:q"])
  })

  test("a turn's end ends Claude's message: what it says after begins another", () => {
    // a stop hook sending Claude back: the same question, a second turn
    assert.deepEqual(brief(blocksOf([user("q"), said("first"), turn, said("second"), turn], null, false)), ["u:q", "t:first", "t:second"])
  })

  test("a write waiting for an answer is asked in its tool's place, and ends the trace", () => {
    const items = [user("q"), thought("x"), tool("r1"), tool("w1", "running")]
    assert.deepEqual(brief(blocksOf(items, null, true, [ask("w1")])), ["u:q", "a[t,r1] ?w1"])
  })

  test("once answered, the write is a tool in the trace again", () => {
    const items = [user("q"), thought("x"), tool("r1"), tool("w1")]
    assert.deepEqual(brief(blocksOf(items, null, false, [])), ["u:q", "a[t,r1,w1]"])
  })

  test("a question whose tool call has not come is asked at the end", () => {
    assert.deepEqual(brief(blocksOf([user("q"), tool("r1")], null, true, [ask("w9")])), ["u:q", "a[r1] ?w9"])
  })

  test("what is being written goes at the end: words apart, thinking in the trace it follows", () => {
    assert.deepEqual(brief(blocksOf([user("q"), tool("r1")], { kind: "text", text: "so far" }, true)), ["u:q", "a[r1] t:so far…"])
    assert.deepEqual(brief(blocksOf([user("q"), tool("r1")], { kind: "thinking", text: "hm" }, true)), ["u:q", "a[r1,…]"])
  })

  test("working with nothing to show yet is thinking, but not while a tool runs or the translator is asked", () => {
    assert.deepEqual(brief(blocksOf([user("q")], null, true)), ["u:q", "a[…]"])
    assert.deepEqual(brief(blocksOf([user("q"), tool("r1", "running")], null, true)), ["u:q", "a[r1]"])
    assert.deepEqual(brief(blocksOf([user("q"), tool("w1", "running")], null, true, [ask("w1")])), ["u:q", "?w1"])
    assert.deepEqual(brief(blocksOf([user("q"), said("a"), turn], null, false)), ["u:q", "t:a"])
  })

  test("after a turn's end, what comes now is a message of its own", () => {
    assert.deepEqual(brief(blocksOf([user("q"), said("a"), turn, user("q2")], null, true)), ["u:q", "t:a", "u:q2", "a[…]"])
  })
})
