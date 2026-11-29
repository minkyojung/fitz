// The conversations' host, on sessions that replay recordings: no Claude Code is started.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { foldAll } from "../../shared/fold.ts"
import { openBook, type BookReader } from "../book.ts"
import { openWriter, type Writer } from "../commands.ts"
import { fixtureBook } from "./fixture-book.ts"
import { createAgentHost, type HostEvent } from "./host.ts"
import { FIXTURE_PARAGRAPHS } from "./fixture-book.ts"
import { openRecords, type Records } from "./records.ts"
import { DEFAULTS } from "./session.ts"
import { recording, stubSessions } from "./stub-session.ts"

const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

describe("the host of the conversations", () => {
  let dir: string
  let path: string
  let book: BookReader
  let writer: Writer
  let records: Records
  let sql: DatabaseSync
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "fitz-host-"))
    path = await fixtureBook(join(dir, "book.db"))
    book = openBook(path)
    writer = openWriter(path)
    records = openRecords(path)
    sql = new DatabaseSync(path, { readOnly: true })
  })
  after(() => {
    book?.close()
    writer?.close()
    records?.close()
    sql?.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const make = (name = "talk") => {
    const sessions = stubSessions(name)
    const host = createAgentHost({ book, writer, records, agentDir: join(dir, "agent"), openSession: sessions.open })
    const heard: HostEvent[] = []
    host.watch((event) => heard.push(event))
    return { host, sessions, heard }
  }
  const firstTurn = (name: string) => { const all = recording(name); return all.slice(0, all.findIndex((m) => m.type === "result") + 1) }

  test("a conversation begins empty, and Claude Code is not started until something is said", async () => {
    const { host, sessions } = make()
    const snapshot = host.start("conv-1")
    assert.deepEqual({ convId: snapshot.convId, items: snapshot.state.items, status: snapshot.state.status, working: snapshot.working }, { convId: "conv-1", items: [], status: "idle", working: false })
    assert.equal(sessions.opened.length, 0)
    assert.deepEqual({ ...sql.prepare("SELECT id, session_id, model, effort FROM agent_conversation WHERE id = 'conv-1'").get() }, { id: "conv-1", session_id: null, model: DEFAULTS.model, effort: DEFAULTS.effort })
    // starting it again is opening it
    assert.deepEqual(host.start("conv-1").state.items, [])
    assert.equal(Number(sql.prepare("SELECT count(*) n FROM agent_conversation WHERE id = 'conv-1'").get()?.n), 1)
    await host.close()
  })

  test("what is said goes to Claude Code, and every message it says is folded and passed on", async () => {
    const { host, sessions, heard } = make()
    host.start("conv-2")
    host.send("conv-2", "이 책의 첫 장을 읽어 줘.")
    await settle()
    assert.equal(sessions.opened.length, 1)
    assert.deepEqual(sessions.opened[0]!.sent, ["이 책의 첫 장을 읽어 줘."])
    assert.equal(sessions.opened[0]!.config.resume, undefined)
    const turn = firstTurn("talk")
    // each message, in order, for this conversation
    const passed = heard.filter((e) => e.type === "message")
    assert.deepEqual(passed.map((e) => e.type === "message" && e.message), turn)
    assert.ok(passed.every((e) => e.convId === "conv-2"))
    // the host's state is the fold of what it passed on
    assert.deepEqual(host.open("conv-2")?.state, foldAll(turn))
    assert.equal(host.open("conv-2")?.working, false)
    await host.close()
    assert.equal(sessions.opened[0]!.closed, true)
  })

  test("the conversation's session id and each turn's end are kept in the book's records", async () => {
    const { host } = make()
    host.start("conv-3")
    host.send("conv-3", "첫 번째")
    await settle()
    const state = host.open("conv-3")!.state
    assert.equal(sql.prepare("SELECT session_id FROM agent_conversation WHERE id = 'conv-3'").get()?.session_id, state.sessionId)
    const said = state.items.find((i) => i.type === "user")
    const turn = state.items.find((i) => i.type === "turn")
    assert.ok(said?.type === "user" && turn?.type === "turn")
    assert.deepEqual({ ...sql.prepare("SELECT session_id, user_uuid, reason, is_error, ms, cost FROM agent_turn WHERE user_uuid = ?").get(said.uuid) },
      { session_id: state.sessionId, user_uuid: said.uuid, reason: "completed", is_error: 0, ms: turn.ms, cost: turn.cost })
    host.send("conv-3", "두 번째")
    await settle()
    assert.equal(Number(sql.prepare("SELECT count(*) n FROM agent_turn WHERE session_id = ?").get(state.sessionId)?.n), 2)
    await host.close()
  })

  test("a second message goes to the same Claude Code; stop interrupts it", async () => {
    const { host, sessions } = make()
    host.start("conv-4")
    host.send("conv-4", "하나")
    await settle()
    host.send("conv-4", "둘")
    await settle()
    assert.equal(sessions.opened.length, 1)
    assert.deepEqual(sessions.opened[0]!.sent, ["하나", "둘"])
    assert.equal(host.open("conv-4")!.state.items.filter((i) => i.type === "turn").length, 2)
    await host.stop("conv-4")
    assert.equal(sessions.opened[0]!.interrupted, 1)
    await host.close()
  })

  test("a Claude Code that has gone is started again on the next message, going on with the same conversation", async () => {
    const { host, sessions, heard } = make()
    host.start("conv-5")
    host.send("conv-5", "하나")
    await settle()
    const sessionId = host.open("conv-5")!.state.sessionId
    sessions.opened[0]!.die()
    await settle()
    assert.equal(host.open("conv-5")!.working, false)
    assert.equal(host.open("conv-5")!.state.items.filter((i) => i.type === "turn").length, 1, "what was said stays")
    host.send("conv-5", "둘")
    await settle()
    assert.equal(sessions.opened.length, 2)
    assert.equal(sessions.opened[1]!.config.resume, sessionId)
    assert.equal(host.open("conv-5")!.state.items.filter((i) => i.type === "turn").length, 2)
    // one that failed says why, to whoever watches
    sessions.opened[1]!.die(new Error("Claude Code exited with code 1"))
    await settle()
    const error = heard.find((e) => e.type === "error")
    assert.ok(error?.type === "error" && error.convId === "conv-5" && /exited with code 1/.test(error.message))
    assert.equal(host.open("conv-5")!.state.status, "idle")
    await host.close()
  })

  test("a conversation that is not there is said so, and nothing is started", async () => {
    const { host, sessions } = make()
    assert.equal(host.open("nobody"), null)
    assert.throws(() => host.send("nobody", "여보세요"), /no conversation/)
    await host.stop("nobody")
    assert.equal(sessions.opened.length, 0)
    await host.close()
  })
})

describe("the writes Claude asks to make", () => {
  let dir: string
  let n = 0
  const open: { close: () => void }[] = []
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-host-asks-")) })
  after(() => {
    for (const o of open) o.close()
    rmSync(dir, { recursive: true, force: true })
  })
  /** A host on a fixture book of its own, as the recording found it: ¶3 to ¶5 are not translated. */
  const make = async (name: "write" | "refuse") => {
    const path = await fixtureBook(join(dir, `book-${n++}.db`))
    const book = openBook(path)
    const writer = openWriter(path)
    const records = openRecords(path)
    const sql = new DatabaseSync(path, { readOnly: true })
    open.push(book, writer, records, sql)
    const sessions = stubSessions(name)
    const host = createAgentHost({ book, writer, records, agentDir: join(dir, "agent"), openSession: sessions.open })
    const heard: HostEvent[] = []
    host.watch((event) => heard.push(event))
    const target = (id: number) => sql.prepare("SELECT target_text FROM segment WHERE id = ?").get(id)?.target_text
    const ops = () => sql.prepare("SELECT actor, tool_use_id, segment_ids FROM ops ORDER BY id").all().map((r) => ({ ...r }))
    const asks = () => heard.flatMap((e) => (e.type === "ask" ? [e.ask] : []))
    const tools = (convId: string) => host.open(convId)!.state.items.flatMap((i) => (i.type === "tool" && i.name === "mcp__fitz__set_translation" ? [i] : []))
    return { host, writer, sessions, heard, target, ops, asks, tools }
  }

  test("a write waits for the translator: what it would do is shown, nothing is written, and Claude Code hears nothing until the answer", async () => {
    const { host, heard, target, ops, asks, tools } = await make("write")
    host.start("c")
    host.send("c", "¶3을 옮겨서 넣어 줘.")
    await settle()
    assert.equal(asks().length, 1)
    const ask = asks()[0]!
    assert.equal(ask.tool, "set_translation")
    assert.deepEqual({ ...ask.preview, after: "" }, { segmentId: 3, before: "", after: "", status: "untranslated", demoted: false })
    assert.ok(ask.preview.after.length > 10)
    // the question is about the tool call the conversation shows, still running
    assert.deepEqual(tools("c").map((t) => [t.id, t.status]), [[ask.toolUseId, "running"]])
    assert.deepEqual(host.open("c")!.asks, [ask])
    assert.equal(host.open("c")!.working, true)
    assert.equal(target(3), null)
    assert.deepEqual(ops(), [])
    assert.deepEqual(heard.filter((e) => e.type === "asked"), [])

    assert.equal(host.answer("c", ask.toolUseId, "allow"), true)
    await settle()
    assert.deepEqual(heard.filter((e) => e.type === "asked"), [{ type: "asked", convId: "c", toolUseId: ask.toolUseId, decision: "allow" }])
    assert.equal(target(3), ask.preview.after)
    assert.deepEqual(ops(), [{ actor: "agent", tool_use_id: ask.toolUseId, segment_ids: "[3]" }])
    assert.deepEqual(tools("c").map((t) => t.status), ["done"])
    assert.deepEqual(host.open("c")!.asks, [])
    assert.equal(host.open("c")!.working, false)
    assert.equal(host.answer("c", ask.toolUseId, "allow"), false, "answered once")
    await host.close()
  })

  test("a write the translator declines is not made, and Claude is told so", async () => {
    const { host, heard, target, ops, asks, tools } = await make("refuse")
    host.start("c")
    host.send("c", "¶5를 옮겨서 넣어 줘.")
    await settle()
    const ask = asks()[0]!
    assert.equal(ask.preview.segmentId, 5)
    host.answer("c", ask.toolUseId, "deny")
    await settle()
    assert.deepEqual(heard.filter((e) => e.type === "asked").map((e) => e.type === "asked" && e.decision), ["deny"])
    assert.equal(target(5), null)
    assert.deepEqual(ops(), [])
    const [tool] = tools("c")
    assert.deepEqual([tool!.status, tool!.result], ["error", "The translator declined this. Do not try it another way; ask, or carry on without it."])
    assert.equal(host.open("c")!.working, false)
    await host.close()
  })

  test("allowed for the conversation, later writes by the tool are made unasked — in that conversation only", async () => {
    const { host, target, ops, asks } = await make("write")
    host.start("c")
    host.send("c", "¶3을 옮겨서 넣어 줘.")
    await settle()
    host.answer("c", asks()[0]!.toolUseId, "always")
    await settle()
    host.send("c", "¶4도.")
    await settle()
    assert.equal(asks().length, 1, "the second write was not asked about")
    assert.ok(String(target(4)).length > 10)
    assert.equal(ops().length, 2)
    await host.close()
  })

  test("a turn stopped while a write waits: the question is withdrawn and nothing is written", async () => {
    const { host, sessions, heard, target, ops, asks } = await make("write")
    host.start("c")
    host.send("c", "¶3을 옮겨서 넣어 줘.")
    await settle()
    const ask = asks()[0]!
    await host.stop("c")
    await settle()
    assert.deepEqual(heard.filter((e) => e.type === "asked"), [{ type: "asked", convId: "c", toolUseId: ask.toolUseId, decision: "cancelled" }])
    assert.equal(sessions.opened[0]!.interrupted, 1)
    assert.equal(target(3), null)
    assert.deepEqual(ops(), [])
    assert.deepEqual(host.open("c")!.asks, [])
    assert.equal(host.answer("c", ask.toolUseId, "allow"), false, "too late to allow")
    await host.close()
  })

  test("a write that cannot be made is refused with its reason, and the translator is not asked", async () => {
    const { host, writer, target, ops, asks, tools } = await make("write")
    // the translator writes ¶3 first: the version Claude read is no longer the paragraph's
    writer.execute("updateSegment", { id: 3, targetDoc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "번역자의 번역" }] }] } })
    host.start("c")
    host.send("c", "¶3을 옮겨서 넣어 줘.")
    await settle()
    assert.deepEqual(asks(), [])
    assert.equal(target(3), "번역자의 번역")
    assert.deepEqual(ops().map((o) => o.actor), ["translator"])
    assert.equal(tools("c").length, 1)
    await host.close()
  })

  test("a host that closes while a write waits does not hang, and writes nothing", async () => {
    const { host, target, asks } = await make("write")
    host.start("c")
    host.send("c", "¶3을 옮겨서 넣어 줘.")
    await settle()
    assert.equal(asks().length, 1)
    await host.close()
    assert.equal(target(3), null)
    assert.equal(FIXTURE_PARAGRAPHS[2]!.target, undefined, "¶3 starts untranslated in the fixture")
  })
})
