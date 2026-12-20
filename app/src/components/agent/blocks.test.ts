// How the assistant panel lays out a conversation: which things go in one of Claude's messages, which go in one trace,
// where a write waiting for the translator's answer is asked, what is said under each message, and what Undo takes.
import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { Checks } from "@shared/checks.ts"
import type { Item } from "@shared/fold.ts"
import type { Ask } from "@shared/live-protocol.ts"

import { blocksOf, type Block } from "./blocks.ts"

const user = (text: string): Item => ({ type: "user", uuid: text, text })
const said = (text: string): Item => ({ type: "text", text })
const thought = (text: string): Item => ({ type: "thinking", text, ms: null })
const tool = (id: string, status: "running" | "done" | "error" = "done"): Item => ({ type: "tool", id, name: "mcp__fitz__read", input: {}, status, result: null })
const ended = (more: Partial<Extract<Item, { type: "turn" }>> = {}): Item => ({ type: "turn", userUuid: null, reason: "completed", isError: false, ms: 1000, cost: null, checks: null, ...more })
const turn = ended()
const passed: Checks = { checked: [3], rounds: [[]] }
const compacted: Item = { type: "compact", trigger: "manual", before: 7030, after: 1459, ms: 8860, summary: "This session is being continued…", error: null }
const ask = (toolUseId: string): Ask => ({ toolUseId, tool: "set_translation", preview: { kind: "translation", segmentId: 5, before: "", after: "번역", status: "untranslated", demoted: false } })
const changes = (standing: string[], undone: string[] = []) => ({ standing: new Set(standing), undone: new Set(undone) })

/** A layout in brief: u:what was said, then each message's runs — t:words, a[...]:a trace of t(hinking) and tool ids
 *  (… for thinking still being written, id… for a tool call whose input is), ?id: a write asked about; c: a compaction
 *  (c… while it is under way). */
const brief = (blocks: Block[]) =>
  blocks.map((block) =>
    block.type === "user"
      ? `u:${block.text}`
      : block.type === "compact"
        ? (block.item ? "c" : "c…")
        : block.type === "retry"
          ? `r${block.retry.attempt}`
        : block.runs
          .map((run) =>
            run.type === "text"
              ? `t:${run.text}${run.live ? "…" : ""}`
              : run.type === "approval"
                ? `?${run.ask.toolUseId}`
                : run.type === "refusal"
                  ? `x:${run.refusal.fallback ?? "none"}`
                  : run.type === "notice"
                    ? `n:${run.notice.content}`
                    : `a[${[...run.steps.map((s) => (s.type === "tool" ? s.id : "t")), ...(run.thinking === null ? [] : ["…"]), ...(run.writing ? [`${run.writing.id}…`] : [])].join(",")}]`,
          )
          .join(" "),
  )
const claudes = (blocks: Block[]) => blocks.flatMap((block) => (block.type === "claude" ? [block] : []))
const users = (blocks: Block[]) => blocks.flatMap((block) => (block.type === "user" ? [block] : []))

describe("blocksOf: what goes where", () => {
  test("each thing said, then Claude's message: thinking and tools in one trace, words apart", () => {
    const items = [user("q1"), thought("x"), tool("r1"), tool("r2"), said("answer"), turn, user("q2"), said("again"), turn]
    assert.deepEqual(brief(blocksOf({ items })), ["u:q1", "a[t,r1,r2] t:answer", "u:q2", "t:again"])
  })

  test("words between tools end one trace and begin another", () => {
    const items = [user("q"), thought("x"), tool("r1"), said("reading on"), tool("r2"), thought("y"), said("done"), turn]
    assert.deepEqual(brief(blocksOf({ items })), ["u:q", "a[t,r1] t:reading on a[r2,t] t:done"])
  })

  test("empty words are not drawn, and a message with nothing in it or to say under it is not either", () => {
    assert.deepEqual(brief(blocksOf({ items: [user("q"), said("  \n"), turn] })), ["u:q"])
  })

  test("a turn's end ends Claude's message: what it says after begins another", () => {
    // a stop hook sending Claude back: the same question, a second turn
    assert.deepEqual(brief(blocksOf({ items: [user("q"), said("first"), turn, said("second"), turn] })), ["u:q", "t:first", "t:second"])
  })

  test("a write waiting for an answer is asked in its tool's place, and ends the trace", () => {
    const items = [user("q"), thought("x"), tool("r1"), tool("w1", "running")]
    assert.deepEqual(brief(blocksOf({ items, working: true, asks: [ask("w1")] })), ["u:q", "a[t,r1] ?w1"])
  })

  test("once answered, the write is a tool in the trace again", () => {
    assert.deepEqual(brief(blocksOf({ items: [user("q"), thought("x"), tool("r1"), tool("w1")] })), ["u:q", "a[t,r1,w1]"])
  })

  test("a question whose tool call has not come is asked at the end", () => {
    assert.deepEqual(brief(blocksOf({ items: [user("q"), tool("r1")], working: true, asks: [ask("w9")] })), ["u:q", "a[r1] ?w9"])
  })

  test("Claude's message keeps its row from before its first word to its end: keyed by what it answers, not by where its first item is", () => {
    const claudeKey = (blocks: ReturnType<typeof blocksOf>) => blocks.findLast((b) => b.type === "claude")!.key
    const asked = [user("a"), said("one"), ended(), user("b")]
    // at work, nothing of it yet; its thinking come; its words; ended
    const keys = [
      claudeKey(blocksOf({ items: asked, working: true })),
      claudeKey(blocksOf({ items: [...asked, thought("x")], working: true, live: { kind: "text", text: "tw" } })),
      claudeKey(blocksOf({ items: [...asked, thought("x"), said("two")], working: true })),
      claudeKey(blocksOf({ items: [...asked, thought("x"), said("two"), ended()] })),
    ]
    assert.deepEqual(new Set(keys).size, 1, keys.join(" "))
    // and each message its own: the one before, and one after a compaction
    const all = blocksOf({ items: [...asked, said("two"), ended(), compacted, said("three"), ended()] })
    const claudes = all.filter((b) => b.type === "claude").map((b) => b.key)
    assert.equal(claudes.length, 3)
    assert.equal(new Set(all.map((b) => b.key)).size, all.length, "no two rows share a key")
  })

  test("what is sent is the translator's at once, at the end, before Claude Code says it back — under the row it will keep", () => {
    const sent = { uuid: "u-new", text: "다음 단락도" }
    // after everything said before; Claude, at work, below it
    assert.deepEqual(brief(blocksOf({ items: [user("q"), said("a"), ended()], sending: [sent], working: true })), ["u:q", "t:a", "u:다음 단락도", "a[…]"])
    // said back: the same row, under the same key
    const before = blocksOf({ items: [user("q")], sending: [sent] }).at(-1)!
    const after = blocksOf({ items: [user("q"), { type: "user", uuid: "u-new", text: "다음 단락도" }] }).at(-1)!
    assert.deepEqual([before.type, before.key], ["user", "u-new"])
    assert.equal(after.key, before.key)
    // nothing to take back yet
    assert.deepEqual(before.type === "user" && before.undo, [])
  })

  test("a refusal and Claude Code's lines are in Claude's message, where they were said", () => {
    const refusal: Item = { type: "refusal", model: "claude-opus-5-5", fallback: "claude-sonnet-5-5", explanation: null }
    const notice: Item = { type: "notice", level: "notice", content: "Context left: 12%", toolUseId: null }
    assert.deepEqual(brief(blocksOf({ items: [user("q"), thought("x"), refusal, said("answered"), notice, ended()] })), ["u:q", "a[t] x:claude-sonnet-5-5 t:answered n:Context left: 12%"])
    const none: Item = { ...refusal, fallback: null }
    assert.deepEqual(brief(blocksOf({ items: [user("q"), none, ended()] })), ["u:q", "x:none"])
  })

  test("what is being written goes at the end: words apart, thinking in the trace it follows", () => {
    assert.deepEqual(brief(blocksOf({ items: [user("q"), tool("r1")], live: { kind: "text", text: "so far" }, working: true })), ["u:q", "a[r1] t:so far…"])
    assert.deepEqual(brief(blocksOf({ items: [user("q"), tool("r1")], live: { kind: "thinking", text: "hm", tokens: 12 }, working: true })), ["u:q", "a[r1,…]"])
    const run = claudes(blocksOf({ items: [user("q")], live: { kind: "thinking", text: "hm", tokens: 12 }, working: true }))[0]!.runs[0]!
    assert.deepEqual(run.type === "activity" && run.thinking, { text: "hm", tokens: 12 })
  })

  test("a tool call being written goes at the end of the trace it follows, and is not taken for thinking", () => {
    const writing = { kind: "tool" as const, id: "w1", name: "mcp__fitz__set_translation", text: '{"id":5,"text":"검사' }
    assert.deepEqual(brief(blocksOf({ items: [user("q"), thought("x"), tool("r1")], live: writing, working: true })), ["u:q", "a[t,r1,w1…]"])
    // after words, it begins a trace of its own
    assert.deepEqual(brief(blocksOf({ items: [user("q"), said("I will write it.")], live: writing, working: true })), ["u:q", "t:I will write it. a[w1…]"])
    const run = claudes(blocksOf({ items: [user("q")], live: writing, working: true }))[0]!.runs[0]!
    assert.ok(run.type === "activity" && run.writing?.name === "mcp__fitz__set_translation" && run.writing.text === writing.text && run.thinking === null)
  })

  test("working with nothing to show yet is thinking, but not while a tool runs or the translator is asked", () => {
    assert.deepEqual(brief(blocksOf({ items: [user("q")], working: true })), ["u:q", "a[…]"])
    assert.deepEqual(brief(blocksOf({ items: [user("q"), tool("r1", "running")], working: true })), ["u:q", "a[r1]"])
    assert.deepEqual(brief(blocksOf({ items: [user("q"), tool("w1", "running")], working: true, asks: [ask("w1")] })), ["u:q", "?w1"])
    assert.deepEqual(brief(blocksOf({ items: [user("q"), said("a"), turn] })), ["u:q", "t:a"])
  })

  test("after a turn's end, what comes now is a message of its own", () => {
    assert.deepEqual(brief(blocksOf({ items: [user("q"), said("a"), turn, user("q2")], working: true })), ["u:q", "t:a", "u:q2", "a[…]"])
  })
})

describe("blocksOf: a compaction", () => {
  test("between turns it stands between the messages, as the recording has it", () => {
    // compact.jsonl: a question answered, /compact (a turn of its own, with nothing of Claude's in it), a question
    const items = [user("q1"), tool("r1"), said("a1"), turn, compacted, turn, user("q2"), said("a2"), turn]
    assert.deepEqual(brief(blocksOf({ items })), ["u:q1", "a[r1] t:a1", "c", "u:q2", "t:a2"])
  })

  test("in the middle of a turn it ends Claude's message there, and the turn's end goes under what comes after", () => {
    const items = [user("q"), tool("w1"), compacted, tool("w2"), said("done"), ended({ checks: { checked: [3], rounds: [[]] } })]
    const blocks = blocksOf({ items, changes: changes(["w1", "w2"]) })
    assert.deepEqual(brief(blocks), ["u:q", "a[w1]", "c", "a[w2] t:done"])
    assert.deepEqual(claudes(blocks).map((message) => message.end?.verdict ?? null), [null, { checked: [3], rounds: [[]] }])
    // the turn is still one: Undo from its question takes both writes
    assert.deepEqual(users(blocks)[0]!.undo, ["w1", "w2"])
  })

  test("while it is under way it says so at the end, and Claude is not said to be thinking", () => {
    assert.deepEqual(brief(blocksOf({ items: [user("q"), said("a"), turn], working: true, compacting: true })), ["u:q", "t:a", "c…"])
  })

  test("read back, a conversation begins with the compaction its file begins with", () => {
    // compact.stored.json: the summary, then what the compaction kept, then the question after it
    const items = [compacted, thought("x"), said("a1"), user("q2"), said("a2")]
    assert.deepEqual(brief(blocksOf({ items })), ["c", "a[t] t:a1", "u:q2", "t:a2"])
  })
})

describe("blocksOf: a request tried again", () => {
  const retry = { attempt: 2, max: 10, delayMs: 4000, error: "overloaded" }
  test("is said last, while it is, and Claude is not said to be thinking meanwhile", () => {
    assert.deepEqual(brief(blocksOf({ items: [user("q")], working: true, retry })), ["u:q", "r2"])
    // after what Claude did so far in the turn
    assert.deepEqual(brief(blocksOf({ items: [user("q"), tool("r1")], working: true, retry })), ["u:q", "a[r1]", "r2"])
  })
})

describe("blocksOf: what is said under Claude's message", () => {
  test("a turn's end goes under the message it ends: how long it took, and the app's verdict", () => {
    const [message] = claudes(blocksOf({ items: [user("q"), said("a"), ended({ ms: 4622, checks: passed })] }))
    assert.deepEqual(message!.end, { ms: 4622, verdict: passed, stopped: false, error: null })
  })

  test("a message still being written has no end yet; one from before the app kept times has none to say", () => {
    assert.equal(claudes(blocksOf({ items: [user("q"), said("a")], working: true }))[0]!.end, null)
    assert.equal(claudes(blocksOf({ items: [user("q"), said("a"), ended({ ms: null })] }))[0]!.end!.ms, null)
  })

  test("a stopped turn says so, and is no error", () => {
    const [message] = claudes(blocksOf({ items: [user("q"), said("a"), ended({ reason: "stopped", isError: false })] }))
    assert.deepEqual(message!.end, { ms: 1000, verdict: null, stopped: true, error: null })
  })

  test("a turn that failed before Claude said anything is still drawn, for its error", () => {
    // as nologin.jsonl ends: Claude Code's own words in Claude's place are not an item; the turn names the error
    const blocks = blocksOf({ items: [user("q"), ended({ reason: "authentication_failed", isError: true, ms: 55 })] })
    assert.deepEqual(brief(blocks), ["u:q", ""])
    assert.equal(claudes(blocks)[0]!.end!.error, "authentication_failed")
  })

  test("the verdict goes once all the turn wrote was taken back, and stays while any of it stands", () => {
    const items = [user("q"), tool("w1"), tool("w2"), said("done"), ended({ checks: passed })]
    assert.equal(claudes(blocksOf({ items, changes: changes([], ["w1", "w2"]) }))[0]!.end!.verdict, null)
    assert.equal(claudes(blocksOf({ items, changes: changes(["w2"], ["w1"]) }))[0]!.end!.verdict, passed)
    // a turn from before this app: no changes known, and its verdict kept
    assert.equal(claudes(blocksOf({ items }))[0]!.end!.verdict, passed)
  })

  test("a verdict says which paragraphs have changed since it was given; none while their versions are not known, nor for one from before versions were kept", () => {
    const checks: Checks = { checked: [3, 5], rounds: [[]], versions: { 3: 6, 5: 9 } }
    const items = [user("q"), tool("w1"), said("done"), ended({ checks })]
    const end = (versions?: Record<string, number>) => claudes(blocksOf({ items, changes: { ...changes(["w1"]), ...(versions && { versions }) } }))[0]!.end!
    assert.equal(end({ 3: 6, 5: 9 }).changed, undefined, "as they were checked")
    assert.deepEqual(end({ 3: 6, 5: 10 }).changed, [5])
    assert.deepEqual(end({ 3: 6 }).changed, [5], "one not there any more has changed too")
    assert.equal(end().changed, undefined, "not known yet")
    assert.equal(claudes(blocksOf({ items: [user("q"), tool("w1"), ended({ checks: passed })], changes: { ...changes(["w1"]), versions: { 3: 7 } } }))[0]!.end!.changed, undefined)
  })

  test("each turn's verdict is judged by that turn's writes alone", () => {
    const items = [user("q1"), tool("w1"), ended({ checks: passed }), user("q2"), tool("w2"), ended({ checks: passed })]
    assert.deepEqual(
      claudes(blocksOf({ items, changes: changes(["w2"], ["w1"]) })).map((message) => message.end!.verdict),
      [null, passed],
    )
  })
})

describe("blocksOf: what Undo from here takes back", () => {
  const items = [user("q1"), tool("r1"), tool("w1"), ended(), user("q2"), tool("w2"), ended(), user("q3"), said("no writes"), ended(), user("q4"), tool("w3"), ended()]

  test("from a turn that wrote what still stands: that turn's writes and every later one's", () => {
    const undo = users(blocksOf({ items, changes: changes(["w1", "w2", "w3"]) })).map((block) => block.undo)
    assert.deepEqual(undo, [["w1", "w2", "w3"], ["w2", "w3"], [], ["w3"]])
  })

  test("what was taken back already is not taken again, and a turn left with nothing standing has no Undo", () => {
    const undo = users(blocksOf({ items, changes: changes(["w1", "w3"], ["w2"]) })).map((block) => block.undo)
    assert.deepEqual(undo, [["w1", "w3"], [], [], ["w3"]])
  })

  test("nothing is offered while Claude works", () => {
    assert.ok(users(blocksOf({ items, working: true, changes: changes(["w1", "w2", "w3"]) })).every((block) => block.undo.length === 0))
  })
})
