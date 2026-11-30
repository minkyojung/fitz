// The conversations' host, on sessions that replay recordings: no Claude Code is started.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { foldAll } from "../../shared/fold.ts"
import { WRITE_TOOLS } from "../../shared/live-protocol.ts"
import { openBook, type BookReader } from "../book.ts"
import { openWriter, type Writer } from "../commands.ts"
import { fixtureBook } from "./fixture-book.ts"
import { createAgentHost, type HostEvent } from "./host.ts"
import { FIXTURE_PARAGRAPHS } from "./fixture-book.ts"
import { openRecords, type Records } from "./records.ts"
import { DEFAULTS } from "./session.ts"
import { recording, stubSessions, stubStore } from "./stub-session.ts"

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
    const store = stubStore(name)
    const host = createAgentHost({ book, writer, records, store, agentDir: join(dir, "agent"), openSession: sessions.open })
    const heard: HostEvent[] = []
    host.watch((event) => heard.push(event))
    return { host, sessions, store, heard }
  }
  const firstTurn = (name: string) => { const all = recording(name); return all.slice(0, all.findIndex((m) => m.type === "result") + 1) }

  test("a conversation begins empty, and Claude Code is not started until something is said", async () => {
    const { host, sessions } = make()
    const snapshot = await host.start("conv-1")
    assert.deepEqual({ convId: snapshot.convId, items: snapshot.state.items, status: snapshot.state.status, working: snapshot.working }, { convId: "conv-1", items: [], status: "idle", working: false })
    assert.equal(sessions.opened.length, 0)
    assert.deepEqual({ ...sql.prepare("SELECT id, session_id, model, effort FROM agent_conversation WHERE id = 'conv-1'").get() }, { id: "conv-1", session_id: null, model: DEFAULTS.model, effort: DEFAULTS.effort })
    // starting it again is opening it
    assert.deepEqual((await host.start("conv-1")).state.items, [])
    assert.equal(Number(sql.prepare("SELECT count(*) n FROM agent_conversation WHERE id = 'conv-1'").get()?.n), 1)
    await host.close()
  })

  test("what is said goes to Claude Code, and every message it says is folded and passed on", async () => {
    const { host, sessions, heard } = make()
    await host.start("conv-2")
    await host.send("conv-2", "이 책의 첫 장을 읽어 줘.")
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
    assert.deepEqual((await host.open("conv-2"))?.state, foldAll(turn))
    assert.equal((await host.open("conv-2"))?.working, false)
    await host.close()
    assert.equal(sessions.opened[0]!.closed, true)
  })

  test("the conversation's session id and each turn's end are kept in the book's records", async () => {
    const { host } = make()
    await host.start("conv-3")
    await host.send("conv-3", "첫 번째")
    await settle()
    const state = (await host.open("conv-3"))!.state
    assert.equal(sql.prepare("SELECT session_id FROM agent_conversation WHERE id = 'conv-3'").get()?.session_id, state.sessionId)
    const said = state.items.find((i) => i.type === "user")
    const turn = state.items.find((i) => i.type === "turn")
    assert.ok(said?.type === "user" && turn?.type === "turn")
    assert.deepEqual({ ...sql.prepare("SELECT session_id, user_uuid, reason, is_error, ms, cost FROM agent_turn WHERE user_uuid = ?").get(said.uuid) },
      { session_id: state.sessionId, user_uuid: said.uuid, reason: "completed", is_error: 0, ms: turn.ms, cost: turn.cost })
    await host.send("conv-3", "두 번째")
    await settle()
    assert.equal(Number(sql.prepare("SELECT count(*) n FROM agent_turn WHERE session_id = ?").get(state.sessionId)?.n), 2)
    await host.close()
  })

  test("a second message goes to the same Claude Code; stop interrupts it", async () => {
    const { host, sessions } = make()
    await host.start("conv-4")
    await host.send("conv-4", "하나")
    await settle()
    await host.send("conv-4", "둘")
    await settle()
    assert.equal(sessions.opened.length, 1)
    assert.deepEqual(sessions.opened[0]!.sent, ["하나", "둘"])
    assert.equal((await host.open("conv-4"))!.state.items.filter((i) => i.type === "turn").length, 2)
    await host.stop("conv-4")
    assert.equal(sessions.opened[0]!.interrupted, 1)
    await host.close()
  })

  test("a Claude Code that has gone is started again on the next message, going on with the same conversation", async () => {
    const { host, sessions, heard } = make()
    await host.start("conv-5")
    await host.send("conv-5", "하나")
    await settle()
    const sessionId = (await host.open("conv-5"))!.state.sessionId
    sessions.opened[0]!.die()
    await settle()
    assert.equal((await host.open("conv-5"))!.working, false)
    assert.equal((await host.open("conv-5"))!.state.items.filter((i) => i.type === "turn").length, 1, "what was said stays")
    await host.send("conv-5", "둘")
    await settle()
    assert.equal(sessions.opened.length, 2)
    assert.equal(sessions.opened[1]!.config.resume, sessionId)
    assert.equal((await host.open("conv-5"))!.state.items.filter((i) => i.type === "turn").length, 2)
    // one that failed says why, to whoever watches
    sessions.opened[1]!.die(new Error("Claude Code exited with code 1"))
    await settle()
    const error = heard.find((e) => e.type === "error")
    assert.ok(error?.type === "error" && error.convId === "conv-5" && /exited with code 1/.test(error.message))
    assert.equal((await host.open("conv-5"))!.state.status, "idle")
    await host.close()
  })

  test("a conversation from before this run of the server is read back with its turns' ends, and gone on with under the same session", async () => {
    const before = make()
    await before.host.start("conv-6")
    await before.host.send("conv-6", "하나")
    await settle()
    await before.host.send("conv-6", "둘")
    await settle()
    const was = (await before.host.open("conv-6"))!.state
    assert.equal(was.items.filter((i) => i.type === "turn").length, 2)
    await before.host.close()

    // the server started again: nothing in memory, the records and Claude Code's file are what there is
    const { host, sessions, store } = make()
    const read = (await host.open("conv-6"))!
    assert.deepEqual(read.state.items, was.items)
    assert.deepEqual({ sessionId: read.state.sessionId, model: read.state.model, status: read.state.status, live: read.state.live, working: read.working, asks: read.asks },
      { sessionId: was.sessionId, model: DEFAULTS.model, status: "idle", live: null, working: false, asks: [] })
    assert.ok(Math.abs(read.state.spent - was.spent) < 1e-9)
    // the file was looked for (and would have been put back) before it was read, and read once however often it is opened
    assert.deepEqual([store.restored, store.reads], [[was.sessionId], [was.sessionId]])
    await Promise.all([host.open("conv-6"), host.start("conv-6")])
    assert.equal(store.reads.length, 1)
    assert.equal(sessions.opened.length, 0, "reading starts no Claude Code")

    // going on: the same session, and what is said now comes after what was read
    await host.send("conv-6", "셋")
    await settle()
    assert.equal(sessions.opened[0]!.config.resume, was.sessionId)
    const now = (await host.open("conv-6"))!.state
    assert.deepEqual(now.items.slice(0, was.items.length), was.items)
    assert.equal(now.items.filter((i) => i.type === "turn").length, 3)
    await host.close()
  })

  test("said to before it is opened, a conversation from before is still read back first", async () => {
    const before = make()
    await before.host.start("conv-7")
    await before.host.send("conv-7", "하나")
    await settle()
    await before.host.close()
    const { host, store } = make()
    await host.send("conv-7", "둘")
    await settle()
    assert.equal(store.reads.length, 1)
    const state = (await host.open("conv-7"))!.state
    // the whole recording as it was read back, then the turn just had
    assert.deepEqual(state.items.slice(0, foldAll(recording("talk")).items.filter((i) => i.type !== "turn").length + 1).filter((i) => i.type === "user").length, 2)
    assert.equal(state.items.at(-1)?.type, "turn")
    await host.close()
  })

  test("a conversation that cannot be read back says so, stays, and is tried again the next time it is opened", async () => {
    const before = make()
    await before.host.start("conv-8")
    await before.host.send("conv-8", "하나")
    await settle()
    await before.host.close()
    const { host, store, heard } = make()
    store.lose(new Error("the file is gone"))
    const empty = (await host.open("conv-8"))!
    assert.deepEqual(empty.state.items, [])
    assert.ok(empty.state.sessionId)
    const error = heard.find((e) => e.type === "error")
    assert.ok(error?.type === "error" && error.convId === "conv-8" && /could not be read back: the file is gone/.test(error.message))
    // a file that is not there reads as nothing at all, which is not an empty conversation
    store.lose(null)
    const read = store.read
    store.read = async () => []
    assert.deepEqual((await host.open("conv-8"))!.state.items, [])
    assert.ok(heard.some((e) => e.type === "error" && /Claude Code has no file for it/.test(e.message)))
    store.read = read
    assert.ok((await host.open("conv-8"))!.state.items.length > 0)
    await host.close()
  })

  test("the conversation's file is kept after every turn, and once more when Claude Code has gone", async () => {
    const { host, sessions, store } = make()
    await host.start("conv-9")
    assert.deepEqual(store.saved, [], "nothing said, nothing to keep")
    await host.send("conv-9", "하나")
    await settle()
    const sessionId = (await host.open("conv-9"))!.state.sessionId!
    assert.deepEqual(store.saved, [sessionId])
    await host.send("conv-9", "둘")
    await settle()
    assert.deepEqual(store.saved, [sessionId, sessionId])
    sessions.opened[0]!.die()
    await settle()
    assert.deepEqual(store.saved, [sessionId, sessionId, sessionId])
    // a copy that fails does not end the conversation
    store.save = () => { throw new Error("disk full") }
    await host.send("conv-9", "셋")
    await settle()
    assert.equal((await host.open("conv-9"))!.state.items.filter((i) => i.type === "turn").length, 3)
    await host.close()
  })

  test("a record that cannot be kept is told, and the conversation goes on: the same Claude Code, the next turn", async () => {
    const sessions = stubSessions("talk")
    const store = stubStore("talk")
    const broken = { ...records, setSession: () => { throw new Error("the disk is full") }, addTurn: () => { throw new Error("the disk is full") } }
    const host = createAgentHost({ book, writer, records: broken, store, agentDir: join(dir, "agent"), openSession: sessions.open })
    const heard: HostEvent[] = []
    host.watch((event) => heard.push(event))
    await host.start("conv-13")
    await host.send("conv-13", "하나")
    await settle()
    assert.equal((await host.open("conv-13"))!.state.items.at(-1)?.type, "turn", "the turn was followed to its end")
    const errors = heard.filter((e) => e.type === "error")
    assert.ok(errors.length >= 1 && errors.every((e) => e.type === "error" && e.convId === "conv-13" && /could not be kept: the disk is full/.test(e.message)))
    assert.deepEqual(heard.filter((e) => e.type === "message").map((e) => e.type === "message" && e.message), firstTurn("talk"), "every message was still passed on")
    assert.equal(store.saved.length, 1, "what does not depend on the record is still done")
    await host.send("conv-13", "둘")
    await settle()
    assert.equal(sessions.opened.length, 1, "the same Claude Code")
    assert.equal((await host.open("conv-13"))!.state.items.filter((i) => i.type === "turn").length, 2)
    await host.close()
  })

  test("the conversations something was said in are listed, the one used last first, each named from how it began", async () => {
    const { host } = make()
    await host.start("conv-10")
    await host.start("conv-11")
    await host.start("conv-12")
    assert.ok(!host.list().some((c) => ["conv-10", "conv-11", "conv-12"].includes(c.id)), "nothing was said in them yet")
    await host.send("conv-11", "  ¶3의 'ledger'를 어떻게 옮길까?\n둘째 줄은 이름에 들지 않는다  ")
    await settle()
    await host.send("conv-10", "가".repeat(100))
    await settle()
    const mine = () => host.list().filter((c) => ["conv-10", "conv-11", "conv-12"].includes(c.id))
    // conv-11 was last used an hour ago (times are kept to the second: the test sets one rather than wait)
    const clock = new DatabaseSync(path)
    clock.exec("UPDATE agent_conversation SET used_at = datetime('now', '-1 hour') WHERE id = 'conv-11'")
    clock.close()
    assert.deepEqual(mine().map((c) => [c.id, c.title]), [["conv-10", `${"가".repeat(60)}…`], ["conv-11", "¶3의 'ledger'를 어떻게 옮길까?"]])
    // a turn in it makes it the one used last; its name stays what it was
    await host.send("conv-11", "이름은 처음 한 말에서 온다")
    await settle()
    assert.deepEqual(mine().map((c) => [c.id, c.title]), [["conv-11", "¶3의 'ledger'를 어떻게 옮길까?"], ["conv-10", `${"가".repeat(60)}…`]])
    assert.match(mine()[0]!.usedAt, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/)
    await host.close()
  })

  test("a conversation that is not there is said so, and nothing is started", async () => {
    const { host, sessions } = make()
    assert.equal(await host.open("nobody"), null)
    await assert.rejects(host.send("nobody", "여보세요"), /no conversation/)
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
  const make = async (name: "write" | "refuse" | "edit") => {
    const path = await fixtureBook(join(dir, `book-${n++}.db`))
    const book = openBook(path)
    const writer = openWriter(path)
    const records = openRecords(path)
    const sql = new DatabaseSync(path, { readOnly: true })
    open.push(book, writer, records, sql)
    const sessions = stubSessions(name)
    const store = stubStore(name)
    const host = createAgentHost({ book, writer, records, store, agentDir: join(dir, "agent"), openSession: sessions.open })
    const heard: HostEvent[] = []
    host.watch((event) => heard.push(event))
    const target = (id: number) => sql.prepare("SELECT target_text FROM segment WHERE id = ?").get(id)?.target_text
    const ops = () => sql.prepare("SELECT actor, tool_use_id, segment_ids FROM ops ORDER BY id").all().map((r) => ({ ...r }))
    const asks = () => heard.flatMap((e) => (e.type === "ask" ? [e.ask] : []))
    const tools = async (convId: string) => (await host.open(convId))!.state.items.flatMap((i) => (i.type === "tool" && WRITE_TOOLS.includes(i.name) ? [i] : []))
    return { host, writer, sessions, heard, target, ops, asks, tools }
  }

  test("a write waits for the translator: what it would do is shown, nothing is written, and Claude Code hears nothing until the answer", async () => {
    const { host, heard, target, ops, asks, tools } = await make("write")
    await host.start("c")
    await host.send("c", "¶3을 옮겨서 넣어 줘.")
    await settle()
    assert.equal(asks().length, 1)
    const ask = asks()[0]!
    assert.equal(ask.tool, "set_translation")
    assert.deepEqual({ ...ask.preview, after: "" }, { segmentId: 3, before: "", after: "", status: "untranslated", demoted: false })
    assert.ok(ask.preview.after.length > 10)
    // the question is about the tool call the conversation shows, still running
    assert.deepEqual((await tools("c")).map((t) => [t.id, t.status]), [[ask.toolUseId, "running"]])
    assert.deepEqual((await host.open("c"))!.asks, [ask])
    assert.equal((await host.open("c"))!.working, true)
    assert.equal(target(3), null)
    assert.deepEqual(ops(), [])
    assert.deepEqual(heard.filter((e) => e.type === "asked"), [])

    assert.equal(host.answer("c", ask.toolUseId, "allow"), true)
    await settle()
    assert.deepEqual(heard.filter((e) => e.type === "asked"), [{ type: "asked", convId: "c", toolUseId: ask.toolUseId, decision: "allow" }])
    assert.equal(target(3), ask.preview.after)
    assert.deepEqual(ops(), [{ actor: "agent", tool_use_id: ask.toolUseId, segment_ids: "[3]" }])
    assert.deepEqual((await tools("c")).map((t) => t.status), ["done"])
    assert.deepEqual((await host.open("c"))!.asks, [])
    assert.equal((await host.open("c"))!.working, false)
    assert.equal(host.answer("c", ask.toolUseId, "allow"), false, "answered once")
    await host.close()
  })

  test("some words changed: the question shows the translation before and after, and what is written is that", async () => {
    const { host, target, ops, asks, tools } = await make("edit")
    const before = String(FIXTURE_PARAGRAPHS[1]!.target)
    await host.start("c")
    await host.send("c", "¶2에서 '등불'을 '가로등'으로만 바꿔 줘.")
    await settle()
    const ask = asks()[0]!
    assert.deepEqual(ask, { toolUseId: ask.toolUseId, tool: "edit_translation", preview: { segmentId: 2, before, after: before.replace("등불", "가로등"), status: "draft", demoted: false } })
    assert.equal(target(2), before, "not yet written")
    host.answer("c", ask.toolUseId, "allow")
    await settle()
    assert.equal(target(2), ask.preview.after)
    assert.deepEqual(ops(), [{ actor: "agent", tool_use_id: ask.toolUseId, segment_ids: "[2]" }])
    assert.deepEqual((await tools("c")).map((t) => [t.name, t.status]), [["mcp__fitz__edit_translation", "done"]])
    await host.close()
  })

  test("allowing one tool for the conversation allows no other", async () => {
    const { host, sessions, heard, asks } = await make("write")
    await host.start("c")
    await host.send("c", "¶3을 옮겨서 넣어 줘.")
    await settle()
    host.answer("c", asks()[0]!.toolUseId, "always")
    await settle()
    const ask = sessions.opened[0]!.config.ask!
    const signal = new AbortController().signal
    // set_translation is made unasked now; edit_translation is still asked about
    assert.equal((await ask("mcp__fitz__set_translation", { id: 4, text: "번역", expectVersion: 4 }, { signal, toolUseID: "toolu_s", requestId: "r1" }))?.behavior, "allow")
    const waiting = ask("mcp__fitz__edit_translation", { id: 2, quote: "등불", replacement: "가로등", expectVersion: 2 }, { signal, toolUseID: "toolu_e", requestId: "r2" })
    await settle()
    assert.deepEqual(asks().map((a) => a.tool), ["set_translation", "edit_translation"])
    assert.ok(heard.some((e) => e.type === "ask" && e.ask.toolUseId === "toolu_e"))
    host.answer("c", "toolu_e", "deny")
    assert.equal((await waiting)?.behavior, "deny")
    // and a tool that is neither read nor one of these is refused unasked
    assert.equal((await ask("Bash", { command: "ls" }, { signal, toolUseID: "toolu_b", requestId: "r3" }))?.behavior, "deny")
    assert.equal(asks().length, 2)
    await host.close()
  })

  test("a write the translator declines is not made, and Claude is told so", async () => {
    const { host, heard, target, ops, asks, tools } = await make("refuse")
    await host.start("c")
    await host.send("c", "¶5를 옮겨서 넣어 줘.")
    await settle()
    const ask = asks()[0]!
    assert.equal(ask.preview.segmentId, 5)
    host.answer("c", ask.toolUseId, "deny")
    await settle()
    assert.deepEqual(heard.filter((e) => e.type === "asked").map((e) => e.type === "asked" && e.decision), ["deny"])
    assert.equal(target(5), null)
    assert.deepEqual(ops(), [])
    const [tool] = await tools("c")
    assert.deepEqual([tool!.status, tool!.result], ["error", "The translator declined this. Do not try it another way; ask, or carry on without it."])
    assert.equal((await host.open("c"))!.working, false)
    await host.close()
  })

  test("allowed for the conversation, later writes by the tool are made unasked — in that conversation only", async () => {
    const { host, target, ops, asks } = await make("write")
    await host.start("c")
    await host.send("c", "¶3을 옮겨서 넣어 줘.")
    await settle()
    host.answer("c", asks()[0]!.toolUseId, "always")
    await settle()
    await host.send("c", "¶4도.")
    await settle()
    assert.equal(asks().length, 1, "the second write was not asked about")
    assert.ok(String(target(4)).length > 10)
    assert.equal(ops().length, 2)
    await host.close()
  })

  test("a turn stopped while a write waits: the question is withdrawn and nothing is written", async () => {
    const { host, sessions, heard, target, ops, asks } = await make("write")
    await host.start("c")
    await host.send("c", "¶3을 옮겨서 넣어 줘.")
    await settle()
    const ask = asks()[0]!
    await host.stop("c")
    await settle()
    assert.deepEqual(heard.filter((e) => e.type === "asked"), [{ type: "asked", convId: "c", toolUseId: ask.toolUseId, decision: "cancelled" }])
    assert.equal(sessions.opened[0]!.interrupted, 1)
    assert.equal(target(3), null)
    assert.deepEqual(ops(), [])
    assert.deepEqual((await host.open("c"))!.asks, [])
    assert.equal(host.answer("c", ask.toolUseId, "allow"), false, "too late to allow")
    await host.close()
  })

  test("a write that cannot be made is refused with its reason, and the translator is not asked", async () => {
    const { host, writer, target, ops, asks, tools } = await make("write")
    // the translator writes ¶3 first: the version Claude read is no longer the paragraph's
    writer.execute("updateSegment", { id: 3, targetDoc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "번역자의 번역" }] }] } })
    await host.start("c")
    await host.send("c", "¶3을 옮겨서 넣어 줘.")
    await settle()
    assert.deepEqual(asks(), [])
    assert.equal(target(3), "번역자의 번역")
    assert.deepEqual(ops().map((o) => o.actor), ["translator"])
    assert.equal((await tools("c")).length, 1)
    await host.close()
  })

  test("a host that closes while a write waits does not hang, and writes nothing", async () => {
    const { host, target, asks } = await make("write")
    await host.start("c")
    await host.send("c", "¶3을 옮겨서 넣어 줘.")
    await settle()
    assert.equal(asks().length, 1)
    await host.close()
    assert.equal(target(3), null)
    assert.equal(FIXTURE_PARAGRAPHS[2]!.target, undefined, "¶3 starts untranslated in the fixture")
  })
})
