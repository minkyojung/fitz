// The fold, against conversations recorded from the real Claude Code (fixtures/*.jsonl, made by record.ts) and the
// same conversations as the SDK reads them back from Claude Code's file (fixtures/*.stored.json).
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, test } from "node:test"

import { applyMessage, emptyConversation, foldAll, foldStored, type Conversation, type Item, type KeptTurn } from "../../shared/fold.ts"

const fixture = (name: string) => readFileSync(join(import.meta.dirname, "fixtures", name), "utf8")
const live = (name: string): unknown[] => fixture(`${name}.jsonl`).split("\n").filter(Boolean).map((line) => JSON.parse(line))
const stored = (name: string): unknown[] => JSON.parse(fixture(`${name}.stored.json`))
const shape = (items: Item[]) => items.map((i) => (i.type === "tool" ? `tool:${i.name}:${i.status}` : i.type))
const deepFreeze = <T>(value: T): T => {
  if (value && typeof value === "object") { Object.values(value).forEach(deepFreeze); Object.freeze(value) }
  return value
}

describe("the fold", () => {
  test("a conversation of two turns: what was said, the tools used, the answers, and each turn's end", () => {
    const state = foldAll(live("talk"))
    assert.deepEqual(shape(state.items), ["user", "tool:mcp__fitz__book:done", "tool:mcp__fitz__read:done", "thinking", "text", "turn", "user", "thinking", "text", "turn"])
    assert.equal(state.status, "idle")
    assert.equal(state.live, null)
    assert.match(state.sessionId ?? "", /^[0-9a-f-]{36}$/)
    assert.equal(state.model, "claude-haiku-5-5")

    const [said, book, read, , answer, turn] = state.items
    assert.deepEqual(said, { type: "user", uuid: said?.type === "user" ? said.uuid : "", text: "이 책의 첫 장을 읽고, 세 번째 단락(¶3)이 무슨 내용인지 한 문장으로 말해 줘." })
    // a tool's result is what the tool answered, as data
    assert.deepEqual(book?.type === "tool" && { input: book.input, title: (book.result as { title: string }).title }, { input: {}, title: "The Ledger" })
    assert.equal(read?.type === "tool" && (read.result as { segments: unknown[] }).segments.length, 5)
    assert.ok(answer?.type === "text" && answer.text.length > 10)
    // the turn is keyed by the message that began it, and says how it ended
    assert.deepEqual(turn?.type === "turn" && { userUuid: turn.userUuid, reason: turn.reason, isError: turn.isError }, { userUuid: said?.type === "user" && said.uuid, reason: "completed", isError: false })
    assert.ok(turn?.type === "turn" && turn.ms !== null && turn.ms > 0 && turn.cost !== null && turn.cost > 0)
    // the second turn's cost is its own, not the running total
    const second = state.items.at(-1)
    assert.ok(second?.type === "turn" && turn?.type === "turn" && second.cost !== null && second.cost < (turn.cost ?? 0) * 3)
    assert.ok(Math.abs(state.spent - ((turn?.type === "turn" ? turn.cost ?? 0 : 0) + (second?.type === "turn" ? second.cost ?? 0 : 0))) < 1e-9)
  })

  test("while an answer is being written it is shown as it grows, and never differs from what it becomes", () => {
    let state: Conversation = emptyConversation
    let grew = 0
    let seenLive = ""
    for (const message of live("talk")) {
      const before = state
      state = applyMessage(state, message)
      if (state.live?.kind === "text") {
        if (state.live.text.length > seenLive.length) grew++
        assert.ok(state.live.text.startsWith(seenLive) || seenLive === "", "the live text only grows")
        seenLive = state.live.text
      }
      // when the finished text arrives, it is what was shown growing
      const added = state.items.length > before.items.length ? state.items.at(-1) : undefined
      if (added?.type === "text") {
        assert.ok(added.text.startsWith(seenLive.slice(0, 20)) && added.text.length >= seenLive.length)
        assert.equal(state.live, null)
        seenLive = ""
      }
    }
    assert.ok(grew > 20, `the text arrived in many pieces (${grew})`)
  })

  test("while Claude writes a tool's input it is shown as it grows, under the call's id and name, and is the call's input once whole", () => {
    let state: Conversation = emptyConversation
    const calls: { id: string; name: string; pieces: number; shown: string }[] = []
    for (const message of live("write")) {
      const before = state
      state = applyMessage(state, message)
      const writing = state.live?.kind === "tool" ? state.live : null
      if (writing) {
        const call = calls.at(-1)
        if (call?.id !== writing.id) calls.push({ id: writing.id, name: writing.name, pieces: 0, shown: writing.text })
        else {
          assert.ok(writing.text.startsWith(call.shown), "the input only grows")
          if (writing.text.length > call.shown.length) call.pieces++
          call.shown = writing.text
        }
      }
      // when the finished call arrives it takes the place of what was being written, and is what was shown
      const added = state.items.length > before.items.length ? state.items.at(-1) : undefined
      if (added?.type === "tool") {
        const call = calls.at(-1)!
        assert.deepEqual([added.id, added.name], [call.id, call.name])
        assert.deepEqual(added.input, JSON.parse(call.shown))
        assert.equal(state.live, null)
      }
    }
    // the recording's three calls: read, then a translation written twice
    assert.deepEqual(calls.map((call) => call.name), ["mcp__fitz__read", "mcp__fitz__set_translation", "mcp__fitz__set_translation"])
    assert.ok(calls.every((call) => call.pieces > 2), `each input arrived in pieces (${calls.map((call) => call.pieces)})`)
  })

  test("a turn that was stopped ends as stopped, not as an error; what was written until then stays", () => {
    const state = foldAll(live("stop"))
    assert.deepEqual(shape(state.items), ["user", "tool:mcp__fitz__book:done", "tool:mcp__fitz__read:done", "thinking", "text", "turn"])
    const turn = state.items.at(-1)
    assert.deepEqual(turn?.type === "turn" && { reason: turn.reason, isError: turn.isError }, { reason: "stopped", isError: false })
    assert.equal(state.status, "idle")
    assert.equal(state.live, null)
  })

  test("read back from Claude Code's file, a conversation folds to the same as it did live — but for the turns' ends, which the file does not hold", () => {
    for (const name of ["talk", "stop", "write", "refuse", "edit", "check", "leave", "term", "note", "place", "nologin"]) {
      const was = foldAll(live(name)).items.filter((i) => i.type !== "turn")
      const read = foldAll(stored(name)).items
      assert.deepEqual(read, was, name)
    }
  })

  test("read back with the turns' ends the app kept, a conversation is what it was live", () => {
    for (const name of ["talk", "stop", "write", "refuse", "edit", "check", "leave", "term", "note", "place", "nologin"]) {
      const was = foldAll(live(name))
      const kept: KeptTurn[] = was.items.flatMap((i) => (i.type === "turn" && i.userUuid ? [{ userUuid: i.userUuid, reason: i.reason, isError: i.isError, ms: i.ms, cost: i.cost, checks: i.checks }] : []))
      assert.ok(kept.length > 0, name)
      const read = foldStored(stored(name), kept)
      assert.deepEqual(read.items, was.items, name)
      assert.deepEqual({ status: read.status, live: read.live }, { status: "idle", live: null }, name)
      assert.ok(Math.abs(read.spent - was.spent) < 1e-9, `${name}: what was spent is the turns' costs together`)
    }
    // a verdict kept with a turn is the turn's again
    const verdict = { checked: [5], rounds: [[{ segmentId: 5, kind: "term" as const, term: "inspector", forms: ["감찰관"] }], []] }
    const [only] = foldAll(live("check")).items.flatMap((i) => (i.type === "turn" && i.userUuid ? [i.userUuid] : []))
    const withVerdict = foldStored(stored("check"), [{ userUuid: only!, reason: "completed", isError: false, ms: 1, cost: 0, checks: verdict }])
    assert.deepEqual(withVerdict.items.flatMap((i) => (i.type === "turn" ? [i.checks] : [])), [verdict])
    // a turn whose end was not kept (the app was closed in the middle of it) simply has none
    const [first] = foldAll(live("talk")).items.flatMap((i) => (i.type === "turn" && i.userUuid ? [{ userUuid: i.userUuid, reason: i.reason, isError: i.isError, ms: i.ms, cost: i.cost, checks: i.checks }] : []))
    const partly = foldStored(stored("talk"), [first!])
    assert.equal(partly.items.filter((i) => i.type === "turn").length, 1)
    assert.equal(partly.items.at(-1)?.type, "text")
    assert.deepEqual(foldStored([], []), { ...emptyConversation })
  })

  test("Claude Code signed in to nothing: what it says in Claude's place is not Claude's, and the turn ends saying why", () => {
    const folded = foldAll(live("nologin"))
    assert.deepEqual(shape(folded.items), ["user", "turn"], "no answer of Claude's")
    const turn = folded.items.at(-1)
    assert.ok(turn?.type === "turn")
    assert.deepEqual({ reason: turn.reason, isError: turn.isError, cost: turn.cost }, { reason: "authentication_failed", isError: true, cost: 0 })
    assert.equal(folded.error, null, "the error goes with the turn it ended")
    // read back from the file, which keeps the words but not the error: no answer of Claude's either
    assert.deepEqual(shape(foldAll(stored("nologin")).items), ["user"])
  })

  test("the note of where the translator is goes beside their message, not in it: only their words are folded", () => {
    for (const items of [foldAll(live("place")).items, foldAll(stored("place")).items]) {
      assert.deepEqual(items.flatMap((i) => (i.type === "user" ? [i.text] : [])), ["이거 무슨 뜻인지 한 문장으로 말해 줘.", "그럼 이건?"])
      assert.ok(!JSON.stringify(items).includes("The translator is in the chapter"))
    }
    // and Claude did not ask which paragraph: it read the chapter and answered
    assert.deepEqual(shape(foldAll(live("place")).items), ["user", "thinking", "tool:mcp__fitz__read:done", "thinking", "text", "turn", "user", "thinking", "text", "turn"])
  })

  test("what the app sends back when a turn would end is not the translator's words, and does not end the turn", () => {
    for (const [name, tools] of [["check", 3], ["leave", 3]] as const) {
      for (const items of [foldAll(live(name)).items, foldAll(stored(name)).items]) {
        assert.deepEqual(items.filter((i) => i.type === "user").length, 1, name)
        assert.ok(!JSON.stringify(items.filter((i) => i.type !== "tool")).includes("fitz checked"), name)
      }
      const { items } = foldAll(live(name))
      assert.equal(items.filter((i) => i.type === "tool").length, tools, name)
      assert.deepEqual(items.flatMap((i) => (i.type === "turn" ? [[i.reason, i.isError]] : [])), [["completed", false]], name)
      assert.equal(items.at(-1)?.type, "turn", name)
    }
  })

  test("a compaction is one item where it was done, with its summary — never the translator's words, nor the command's", () => {
    const sayings = (items: Item[]) => items.flatMap((i) => (i.type === "user" ? [i.text] : []))
    // live: what Claude Code says of it, all of it
    let state: Conversation = emptyConversation
    const compacting: boolean[] = []
    for (const message of live("compact")) {
      state = applyMessage(state, message)
      if (compacting.at(-1) !== state.compacting) compacting.push(state.compacting)
    }
    assert.deepEqual(compacting, [false, true, false])
    const compacted = state.items.filter((i) => i.type === "compact")
    assert.equal(compacted.length, 1)
    assert.deepEqual({ ...compacted[0]!, summary: null }, { type: "compact", trigger: "manual", before: 7030, after: 1459, ms: 8860, summary: null, error: null })
    assert.match(compacted[0]!.summary!, /^This session is being continued from a previous conversation/)
    assert.deepEqual(sayings(state.items), ["이 책의 첫 장을 읽고, 세 번째 단락(¶3)이 무슨 내용인지 한 문장으로 말해 줘.", "앞에서 내가 물어본 단락이 몇 번이었지?"])
    // it stands between the turn before and the one after
    assert.deepEqual(state.items.map((i) => i.type).slice(5, 8), ["turn", "compact", "turn"])

    // read back: the file begins at the compaction, keeps no figures of it, and marks the summary instead
    const read = foldAll(stored("compact")).items
    assert.equal(read[0]?.type, "compact")
    assert.deepEqual({ ...read[0]!, summary: null }, { type: "compact", trigger: null, before: null, after: null, ms: null, summary: null, error: null })
    assert.equal((read[0] as Extract<Item, { type: "compact" }>).summary, compacted[0]!.summary)
    assert.deepEqual(sayings(read), ["앞에서 내가 물어본 단락이 몇 번이었지?"])
  })

  test("a compaction that fails says so, and why", () => {
    const failed = foldAll([
      { type: "system", subtype: "status", status: "compacting" },
      { type: "system", subtype: "status", status: null, compact_result: "failed", compact_error: "Conversation too long to summarize" },
    ])
    assert.equal(failed.compacting, false)
    assert.deepEqual(failed.items, [{ type: "compact", trigger: null, before: null, after: null, ms: null, summary: null, error: "Conversation too long to summarize" }])
  })

  test("the plan's limit is the last said of it: allowed, nearing it, reached — and what the SDK does not name is not read", () => {
    // as Claude Code said it on 2026-12-05 (one turn, nothing kept): the use of the window only in unifiedWindows, a
    // field the SDK's types do not have
    const said = { type: "rate_limit_event", rate_limit_info: { status: "allowed", resetsAt: 1796598000, rateLimitType: "seven_day", overageStatus: "rejected", isUsingOverage: false, unifiedWindows: { seven_day: { utilization: 0.27, resetsAt: 1796598000, status: "allowed" } } } }
    assert.deepEqual(foldAll([said]).limit, { status: "allowed", window: "seven_day", resetsAt: 1796598000, utilization: null })
    const nearing = { type: "rate_limit_event", rate_limit_info: { status: "allowed_warning", rateLimitType: "five_hour", resetsAt: 1796500000, utilization: 0.8 } }
    const reached = { type: "rate_limit_event", rate_limit_info: { status: "rejected", rateLimitType: "five_hour", resetsAt: 1796500000 } }
    assert.deepEqual(foldAll([said, nearing]).limit, { status: "allowed_warning", window: "five_hour", resetsAt: 1796500000, utilization: 0.8 })
    assert.deepEqual(foldAll([said, nearing, reached]).limit, { status: "rejected", window: "five_hour", resetsAt: 1796500000, utilization: null })
    // a status the SDK does not name changes nothing
    assert.deepEqual(foldAll([nearing, { type: "rate_limit_event", rate_limit_info: { status: "paused" } }]).limit?.status, "allowed_warning")
  })

  test("a request tried again is the state while it is, and goes when anything more of the turn comes", () => {
    const retry = { type: "system", subtype: "api_retry", attempt: 2, max_retries: 10, retry_delay_ms: 4000, error_status: 529, error: "overloaded" }
    assert.deepEqual(foldAll([retry]).retry, { attempt: 2, max: 10, delayMs: 4000, error: "overloaded" })
    // a connection that gave no answer has no status, and its error is the SDK's
    assert.deepEqual(foldAll([{ ...retry, error_status: null, error: "unknown" }]).retry?.error, "unknown")
    const after = live("talk").find((m) => (m as { type: string }).type === "stream_event")
    assert.equal(foldAll([retry, after]).retry, null)
    assert.equal(foldAll([retry, { type: "result", subtype: "success", terminal_reason: "completed" }]).retry, null)
    // what the turn shows is otherwise as it was
    assert.deepEqual(foldAll([retry, after]).items, foldAll([after]).items)
  })

  test("how long Claude thought: from what passed before it to its end, by Claude Code's times — the same live and read back", () => {
    const times = (messages: unknown[]) => foldAll(messages).items.flatMap((i) => (i.type === "thinking" ? [i.ms] : []))
    // talk: the tool's answer at 08.519, the thinking done at 11.451; the next message at 11.719, its thinking at 15.353
    assert.deepEqual(times(live("talk")), [2932, 3634])
    for (const name of ["talk", "stop", "write", "refuse", "edit", "check", "leave", "term", "note", "place"]) {
      assert.ok(times(live(name)).every((ms) => ms !== null && ms > 0), name)
      assert.deepEqual(times(stored(name)), times(live(name)), name)
    }
    // what the app says back as a turn would end is not counted from (live a message, in the file a line 2 ms on):
    // leave's second thinking counts from Claude's words before it, 49.980 to 53.283
    assert.deepEqual(times(live("leave")), [5051, 3303])
    // read back after a compaction, the file begins at the summary: a thinking kept from before it has nothing to count
    // from, and no time
    assert.deepEqual([times(live("compact")), times(stored("compact"))], [[3293], [null]])
  })

  test("a thinking's time is none where a time is not known, or makes no sense", () => {
    const at = (timestamp: unknown, content: unknown[] = [{ type: "text", text: "x" }]) => ({ type: "assistant", timestamp, message: { content } })
    const thinking = [{ type: "thinking", thinking: "hm" }]
    const ms = (messages: unknown[]) => foldAll(messages).items.flatMap((i) => (i.type === "thinking" ? [i.ms] : []))
    assert.deepEqual(ms([at("2026-12-06T00:00:00.000Z"), at("2026-12-06T00:00:01.500Z", thinking)]), [1500])
    assert.deepEqual(ms([at(undefined, thinking)]), [null]) // nothing before it
    assert.deepEqual(ms([at("2026-12-06T00:00:00.000Z"), at("not a time", thinking)]), [null])
    assert.deepEqual(ms([at("2026-12-06T00:00:02.000Z"), at("2026-12-06T00:00:01.000Z", thinking)]), [null]) // before what came before
  })

  test("while Claude thinks, about how many tokens it has come to, as Claude Code last said — and nothing of it after", () => {
    const messages = live("talk")
    const done = messages.findIndex((m) => (m as { type: string; message?: { content: { type: string }[] } }).type === "assistant" && (m as { message: { content: { type: string }[] } }).message.content[0]!.type === "thinking")
    const thinking = foldAll(messages.slice(0, done)).live
    // the first thinking's last estimate before it was done
    assert.deepEqual(thinking?.kind === "thinking" && thinking.tokens, 279)
    assert.equal(foldAll(messages.slice(0, done + 1)).live, null)
    // said before any thinking is being written, or while something else is, it is not read
    const estimate = { type: "system", subtype: "thinking_tokens", estimated_tokens: 40, estimated_tokens_delta: 40 }
    assert.equal(foldAll([estimate]).live, null)
    const text = foldAll([{ type: "stream_event", event: { type: "content_block_start", content_block: { type: "text" } } }, estimate]).live
    assert.deepEqual(text, { kind: "text", text: "" })
    const begun = foldAll([{ type: "stream_event", event: { type: "content_block_start", content_block: { type: "thinking" } } }]).live
    assert.deepEqual(begun, { kind: "thinking", text: "", tokens: null })
  })

  // Not recorded (a refusal cannot be asked for, and should not be): made as the SDK's types say (0.3.332).
  const system = (subtype: string, more: Record<string, unknown>) => ({ type: "system", subtype, uuid: `s-${subtype}`, session_id: "s", ...more })
  const declined = (more: Record<string, unknown> = {}) =>
    system("model_refusal_fallback", { trigger: "refusal", direction: "retry", scope: "session", original_model: "claude-opus-5-5", fallback_model: "claude-sonnet-5-5", request_id: null, content: "…", ...more })

  test("a model that declined, answered by another: what it had said is taken back, and the refusal stands in its place", () => {
    const talk = live("talk")
    // the first turn as far as its thinking: the thinking is the declined model's, and is taken back
    const upTo = talk.findIndex((m) => (m as { type: string }).type === "assistant" && JSON.stringify(m).includes('"type":"thinking"'))
    const thought = talk[upTo] as { uuid: string }
    const before = foldAll(talk.slice(0, upTo + 1))
    assert.equal(before.items.at(-1)?.type, "thinking")
    const after = applyMessage(before, declined({ retracted_message_uuids: [thought.uuid, "never-seen"], api_refusal_explanation: "Not this." }))
    assert.deepEqual(after.items, [...before.items.slice(0, -1), { type: "refusal", model: "claude-opus-5-5", fallback: "claude-sonnet-5-5", explanation: "Not this." }])
    assert.equal(after.live, null)
    // Claude's blocks carry their message's uuid, the same read back: what the file gives is what was live
    assert.deepEqual(foldAll(stored("talk")).items.flatMap((i) => ("uuid" in i && i.type !== "user" ? [i.uuid] : [])), foldAll(talk).items.flatMap((i) => ("uuid" in i && i.type !== "user" ? [i.uuid] : [])))
  })

  test("a refusal answered by none is said; a subagent's is not the conversation's", () => {
    const refused = foldAll([system("model_refusal_no_fallback", { original_model: "claude-opus-5-5", request_id: null, api_refusal_category: "cyber", api_refusal_explanation: null, content: "…" })])
    assert.deepEqual(refused.items, [{ type: "refusal", model: "claude-opus-5-5", fallback: null, explanation: null }])
    assert.deepEqual(foldAll([declined({ scope: "local" })]).items, [])
    // from an older Claude Code, with no scope: the session's
    assert.equal(foldAll([declined({ scope: undefined })]).items.length, 1)
  })

  test("Claude Code's lines in the conversation: all but what it keeps to its own view; a tool's progress said again in place", () => {
    const line = (level: string, content: string, more: Record<string, unknown> = {}) => system("informational", { level, content, ...more })
    const state = foldAll([line("info", "kept to itself"), line("notice", "Context left: 12%"), line("warning", "slow", { tool_use_id: "t1" }), line("suggestion", "Tip"), line("warning", "slower", { tool_use_id: "t1" }), line("loud", "unknown level"), line("notice", "  ")])
    assert.deepEqual(state.items, [
      { type: "notice", level: "notice", content: "Context left: 12%", toolUseId: null },
      { type: "notice", level: "warning", content: "slower", toolUseId: "t1" },
      { type: "notice", level: "suggestion", content: "Tip", toolUseId: null },
    ])
  })

  test("what Claude Code could not save, as it said on its way out", () => {
    const lost = foldAll([system("session_writes_lost", { error_code: "ENOSPC", lost: ["transcript", "global_config"], transcript_session_ids: ["s"] })]).lost
    assert.deepEqual(lost, { code: "ENOSPC", what: ["transcript", "global_config"] })
    assert.equal(emptyConversation.lost, null)
  })

  test("folding changes nothing it was given, and skips what it does not know", () => {
    let state = deepFreeze(emptyConversation)
    for (const message of live("stop")) state = deepFreeze(applyMessage(state, deepFreeze(message)))
    const before = JSON.stringify(state)
    for (const odd of [null, 3, "text", {}, { type: "from-the-future", data: 1 }, { type: "system", subtype: "unheard-of" }, { type: "stream_event", event: { type: "new_kind" } }, { type: "assistant" }, { type: "user", message: { content: [{ type: "tool_result", tool_use_id: "nobody" }] } }])
      state = applyMessage(state, odd)
    assert.equal(JSON.stringify(state), before)
  })
})
