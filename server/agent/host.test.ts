// The conversations' host, on sessions that replay recordings: no Claude Code is started.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, mock, test } from "node:test"

import { foldAll } from "../../shared/fold.ts"
import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk"

import type { Checks } from "../../shared/checks.ts"
import { WRITE_TOOLS, type Ask, type ModelChoice, type Place } from "../../shared/live-protocol.ts"
import { openBook, type BookReader } from "../book.ts"
import { openWriter, type Writer } from "../commands.ts"
import { openSettings } from "../settings.ts"
import { fixtureBook } from "./fixture-book.ts"
import type { Sent } from "./egress.ts"
import { createAgentHost, type HostEvent } from "./host.ts"
import { FIXTURE_PARAGRAPHS } from "./fixture-book.ts"
import { openRecords, type Records } from "./records.ts"
import { DEFAULTS, TRANSLATOR_PRINCIPLES, type Session, type SessionConfig } from "./session.ts"
import type { Plan } from "./usage.ts"
import { STUB_CONTEXT, STUB_MODELS, STUB_PLAN, recording, stubSessions, stubStore } from "./stub-session.ts"
import { makeWrite, proposeWrite, type AgentLibrary } from "./tools.ts"

/** A write as its card, allowed, makes it: proposed as the card is shown, then made. */
const allowed = (library: AgentLibrary, name: string, input: Record<string, unknown>, toolUseId: string) => {
  proposeWrite(library, name, input, toolUseId)
  return makeWrite(library, name, input, toolUseId)
}

/** The preview of a write of a translation, as these tests expect it to be. */
const translationOf = (ask: Ask) => {
  assert.equal(ask.preview.kind, "translation")
  return ask.preview as Extract<Ask["preview"], { kind: "translation" }>
}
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
  const make = (name = "talk", { idleMs, closingMs = 0, egress, askModels, settings }: { idleMs?: number; closingMs?: number; egress?: (sent: Sent) => void; askModels?: () => Promise<ModelChoice[] | null>; settings?: ReturnType<typeof openSettings> } = {}) => {
    const sessions = stubSessions(name)
    const store = stubStore(name)
    // ending takes a while, as Claude Code's does (0.4–0.5 s): it writes its file on its way out
    const openSession = (config: SessionConfig): Session => {
      const session = sessions.open(config)
      return closingMs ? { ...session, close: async () => { await new Promise((r) => setTimeout(r, closingMs)); await session.close() } } : session
    }
    const host = createAgentHost({ book, writer, records, store, agentDir: join(dir, "agent"), openSession, ...(idleMs !== undefined && { idleMs }), ...(egress && { egress }), ...(askModels && { askModels }), ...(settings && { settings }) })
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

  test("what the translator says is recorded before it goes to Claude Code; what cannot be recorded does not go", async () => {
    const kept: Sent[] = []
    const { host, sessions } = make("talk", { egress: (sent) => { kept.push(sent) } })
    await host.start("conv-egress")
    await host.send("conv-egress", "이 책의 첫 장을 읽어 줘.")
    await settle()
    assert.deepEqual(kept, [{ convId: "conv-egress", kind: "message", text: "이 책의 첫 장을 읽어 줘." }])
    // and every session is told where its tools' answers are recorded
    sessions.opened[0]!.config.sent!("read", "toolu_1", "{}")
    assert.deepEqual(kept.at(-1), { convId: "conv-egress", kind: "tool", tool: "read", toolUseId: "toolu_1", text: "{}" })
    await host.close()

    const broken = make("talk", { egress: () => { throw new Error("disk full") } })
    await broken.host.start("conv-unkept")
    await assert.rejects(broken.host.send("conv-unkept", "보내지 않을 말"), /disk full/)
    assert.deepEqual(broken.sessions.opened.map((s) => s.sent), [[]])
    await broken.host.close()
  })

  test("a search of the web and a page read go unasked, each recorded before it goes; one not recorded, or of this computer, does not go", async () => {
    const kept: Sent[] = []
    const { host, sessions, heard } = make("web", { egress: (sent) => { kept.push(sent) } })
    await host.start("conv-web")
    await host.send("conv-web", "웹에서 찾아 줘.")
    await settle()
    const uses = recording("web").flatMap((m) => (m.type === "assistant" ? (m.message.content as { type: string; id?: string; name?: string; input?: unknown }[]) : [])).filter((b) => b.type === "tool_use")
    assert.deepEqual(uses.map((u) => u.name), ["WebSearch", "WebFetch"])
    assert.deepEqual(kept, [
      { convId: "conv-web", kind: "message", text: "웹에서 찾아 줘." },
      ...uses.map((u) => ({ convId: "conv-web", kind: "web", tool: u.name, toolUseId: u.id, text: JSON.stringify(u.input) })),
    ])
    // nobody was asked, and both are done in the conversation
    assert.deepEqual(heard.filter((e) => e.type === "ask"), [])
    const opened = (await host.open("conv-web"))!
    assert.deepEqual(opened.asks, [])
    assert.deepEqual(opened.state.items.flatMap((i) => (i.type === "tool" ? [[i.name, i.status]] : [])), [["WebSearch", "done"], ["WebFetch", "done"]])

    const ask = sessions.opened[0]!.config.ask!
    const signal = new AbortController().signal
    const local = await ask("WebFetch", { url: "http://127.0.0.1:5173/book.pdf", prompt: "x" }, { signal, toolUseID: "toolu_local", requestId: "r1" })
    assert.deepEqual(local, { behavior: "deny", message: "Pages on this computer or its local network cannot be read." })
    assert.equal(kept.length, 3, "what does not go is not recorded")
    await host.close()

    const broken = make("web", { egress: (sent) => { if (sent.kind === "web") throw new Error("disk full") } })
    await broken.host.start("conv-web-unkept")
    await broken.host.send("conv-web-unkept", "웹에서 찾아 줘.")
    const unkept = await broken.sessions.opened[0]!.config.ask!("WebSearch", { query: "x" }, { signal, toolUseID: "toolu_unkept", requestId: "r2" })
    assert.deepEqual(unkept, { behavior: "deny", message: "fitz could not record this use of the web, so it did not go." })
    await broken.host.close()
  })

  /** Places in the invented book, and the notes describePlace makes of them (place.test.ts). */
  const AT_3: Place = { chapterId: 1, onScreen: [1, 5], at: { segmentId: 3, side: "target", words: null } }
  const NOTE_3 = "The translator is in the chapter “1: The Harbor” (chapterId 1), with ¶1–¶5 on screen.\nThey are at ¶3, in its translation, which is empty so far."
  const AT_5: Place = { chapterId: 1, onScreen: null, at: { segmentId: 5, side: "source", words: "the inspector finally came" } }
  const NOTE_5 = "The translator is in the chapter “1: The Harbor” (chapterId 1).\nThey chose these words in ¶5's source: “the inspector finally came”"

  test("where the translator is goes with their message as a note, recorded as it goes; a place the book does not have adds none", async () => {
    const kept: Sent[] = []
    const { host, sessions } = make("talk", { egress: (sent) => { kept.push(sent) } })
    await host.start("conv-place")
    await host.send("conv-place", "이거 무슨 뜻이야?", AT_3)
    await settle()
    await host.send("conv-place", "고마워")
    await settle()
    await host.send("conv-place", "여기는?", { chapterId: 99, onScreen: null, at: null })
    await settle()
    assert.deepEqual(sessions.opened[0]!.notes, [NOTE_3, null, null])
    // the message first, then its note as Claude Code takes it
    assert.deepEqual(kept.filter((k) => k.kind !== "tool"), [
      { convId: "conv-place", kind: "message", text: "이거 무슨 뜻이야?" },
      { convId: "conv-place", kind: "context", text: NOTE_3 },
      { convId: "conv-place", kind: "message", text: "고마워" },
      { convId: "conv-place", kind: "message", text: "여기는?" },
    ])
    await host.close()
  })

  test("each note goes with its own message — the same words twice too, in the order sent — and only once", async () => {
    const kept: Sent[] = []
    // Claude Code asks for the note when it takes the message, which may be later (mid-turn): here, when the test says
    let context: SessionConfig["context"]
    const sessions = stubSessions("talk")
    const host = createAgentHost({
      book, writer, records, store: stubStore("talk"), agentDir: join(dir, "agent"), egress: (sent) => { kept.push(sent) },
      openSession: (config) => {
        context = config.context
        return sessions.open({ ...config, context: undefined })
      },
    })
    await host.start("conv-notes")
    await host.send("conv-notes", "이것도", AT_3)
    await host.send("conv-notes", "이것도", AT_5)
    await host.send("conv-notes", "그리고", AT_3)
    assert.equal(context!("그리고"), NOTE_3)
    assert.equal(context!("이것도"), NOTE_3)
    assert.equal(context!("이것도"), NOTE_5)
    assert.equal(context!("이것도"), null, "taken once")
    assert.equal(context!("보낸 적 없는 말"), null)
    assert.deepEqual(kept.filter((k) => k.kind === "context").map((k) => k.text), [NOTE_3, NOTE_3, NOTE_5])
    await host.close()
  })

  test("a note that cannot be recorded does not go; notes not taken when Claude Code goes go with it", async () => {
    let context: SessionConfig["context"]
    const sessions = stubSessions("talk")
    const host = createAgentHost({
      book, writer, records, store: stubStore("talk"), agentDir: join(dir, "agent"),
      egress: (sent) => { if (sent.kind === "context") throw new Error("disk full") },
      openSession: (config) => {
        context = config.context
        return sessions.open({ ...config, context: undefined })
      },
    })
    await host.start("conv-unnoted")
    await host.send("conv-unnoted", "이거", AT_3)
    // the session's hook lets the message go without it (session.test.ts)
    assert.throws(() => context!("이거"), /disk full/)
    await settle()
    await host.send("conv-unnoted", "이거", AT_5)
    sessions.opened[0]!.die()
    await settle()
    await host.send("conv-unnoted", "저거")
    await settle()
    assert.equal(sessions.opened.length, 2)
    assert.equal(context!("이거"), null, "the note of the Claude Code that went is gone with it")
    await host.close()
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

  // ── a Claude Code left idle is ended, and started again on the next message ──
  // the idle time on a clock the test moves (node:test's mock timers), not the machine's: a busy machine, whose timers
  // fire late, says the same. What a message sets off runs to its end meanwhile (setImmediate is not mocked: it lets the
  // host's promises and the stub's work go on); then the clock is moved, and what was due by then has run.
  type Clock = { mock: { timers: { enable: (o: { apis: "setTimeout"[] }) => void; tick: (ms: number) => void } } }
  const clocked = (t: Clock) => t.mock.timers.enable({ apis: ["setTimeout"] })
  const ran = async () => {
    for (let i = 0; i < 20; i++) await new Promise((resolve) => setImmediate(resolve))
  }
  const elapse = async (t: Clock, ms: number) => {
    t.mock.timers.tick(ms)
    await ran()
  }
  const turns = async (host: ReturnType<typeof make>["host"], convId: string) => (await host.open(convId))!.state.items.filter((i) => i.type === "turn").length

  test("a Claude Code idle for the idle time is ended; the next message starts another on the same session, nothing lost", async (t) => {
    clocked(t)
    const { host, sessions } = make("talk", { idleMs: 40 })
    await host.start("idle-1")
    await host.send("idle-1", "하나")
    await ran()
    const sessionId = (await host.open("idle-1"))!.state.sessionId
    await elapse(t, 39)
    assert.equal(sessions.opened[0]!.closed, false, "not yet")
    await elapse(t, 1)
    assert.equal(sessions.opened[0]!.closed, true, "ended once idle long enough")
    assert.equal((await host.open("idle-1"))!.working, false)
    assert.equal(await turns(host, "idle-1"), 1, "what was said stays")

    await host.send("idle-1", "둘")
    await ran()
    assert.equal(sessions.opened.length, 2)
    assert.equal(sessions.opened[1]!.config.resume, sessionId)
    assert.deepEqual(sessions.opened[1]!.sent, ["둘"])
    assert.equal(await turns(host, "idle-1"), 2)
    await host.close()
  })

  test("how much is used is asked of the conversation's Claude Code while it runs; the plan's limits as last said once it has gone", async (t) => {
    clocked(t)
    const { host, sessions } = make("talk", { idleMs: 40 })
    await host.start("use-1")
    // nothing has run yet: nothing is asked, and nothing is started to ask it
    assert.deepEqual(await host.usage("use-1"), { context: null, plan: null })
    assert.equal(sessions.opened.length, 0)

    await host.send("use-1", "하나")
    await ran()
    assert.deepEqual(await host.usage("use-1"), { context: STUB_CONTEXT, plan: STUB_PLAN })
    assert.equal(sessions.opened[0]!.usageAsked, 2)

    // gone idle: the context is that Claude Code's, gone with it; the plan's limits are the account's, and stay
    await elapse(t, 40)
    assert.equal(sessions.opened[0]!.closed, true)
    assert.deepEqual(await host.usage("use-1"), { context: null, plan: STUB_PLAN })
    // another conversation, never run, hears the account's limits too
    await host.start("use-2")
    assert.deepEqual(await host.usage("use-2"), { context: null, plan: STUB_PLAN })
    assert.equal(sessions.opened.length, 1, "nothing was started to be asked")
    await host.close()
  })

  test("a conversation's model and effort: as kept, chosen before Claude Code runs and when it does, heard by every page", async () => {
    const { host, sessions, heard } = make("talk")
    const begun = await host.start("pick-1")
    assert.deepEqual(begun.choice, { model: DEFAULTS.model, effort: DEFAULTS.effort })
    // no Claude Code to ask which models there are (a stand-in session's host has none): not known until one has said
    assert.equal(await host.models("pick-1"), null)
    assert.equal(sessions.opened.length, 0)

    // chosen before any runs: kept, said, and the Claude Code started next is run so
    await host.choose("pick-1", { model: "claude-haiku-5-5", effort: "low" })
    assert.deepEqual(heard.filter((e) => e.type === "snapshot" && e.convId === "pick-1").at(-1)?.type === "snapshot" && (heard.filter((e) => e.type === "snapshot").at(-1) as { choice: unknown }).choice, { model: "claude-haiku-5-5", effort: "low" })
    assert.deepEqual({ ...sql.prepare("SELECT model, effort FROM agent_conversation WHERE id = 'pick-1'").get() }, { model: "claude-haiku-5-5", effort: "low" })
    await host.send("pick-1", "하나")
    await settle()
    assert.deepEqual([sessions.opened[0]!.config.model, sessions.opened[0]!.config.effort], ["claude-haiku-5-5", "low"])
    assert.deepEqual(await host.models("pick-1"), STUB_MODELS)

    // chosen while it runs: said to it at once; an effort the model cannot run at is the nearest it can
    await host.choose("pick-1", { model: "claude-haiku-5-5", effort: "max" })
    assert.deepEqual(sessions.opened[0]!.chosen, [{ model: "claude-haiku-5-5", effort: "high" }])
    assert.deepEqual((await host.open("pick-1"))!.choice, { model: "claude-haiku-5-5", effort: "high" })
    // a model Claude Code does not offer is refused, and nothing changes
    await assert.rejects(host.choose("pick-1", { model: "claude-nothing-1", effort: "low" }), /not a model Claude Code offers/)
    assert.deepEqual((await host.open("pick-1"))!.choice, { model: "claude-haiku-5-5", effort: "high" })
    await host.close()
  })

  test("a new conversation starts at the choice the translator made last, or at the one set in the settings — of a model offered", async () => {
    const settings = openSettings(join(dir, "starting", "settings.json"))
    const { host, sessions } = make("talk", { settings, askModels: async () => STUB_MODELS })
    const row = (id: string) => ({ ...sql.prepare("SELECT model, effort FROM agent_conversation WHERE id = ?").get(id) })
    assert.deepEqual((await host.start("start-1")).choice, DEFAULTS)

    // a choice made is kept in the settings, and the next new conversation starts at it — kept, and run so
    await host.choose("start-1", { model: "claude-haiku-5-5", effort: "high" })
    assert.deepEqual(settings.get().lastChoice, { model: "claude-haiku-5-5", effort: "high" })
    assert.deepEqual((await host.start("start-2")).choice, { model: "claude-haiku-5-5", effort: "high" })
    assert.deepEqual(row("start-2"), { model: "claude-haiku-5-5", effort: "high" })
    await host.send("start-2", "하나")
    await settle()
    assert.deepEqual([sessions.opened[0]!.config.model, sessions.opened[0]!.config.effort], ["claude-haiku-5-5", "high"])

    // one set in the settings: every new conversation starts at it, whatever was chosen since
    settings.save({ newConversationChoice: { model: "claude-opus-5-5", effort: "max" } })
    await host.choose("start-2", { model: "claude-haiku-5-5", effort: "low" })
    assert.deepEqual(settings.get().lastChoice, { model: "claude-haiku-5-5", effort: "low" })
    assert.deepEqual((await host.start("start-3")).choice, { model: "claude-opus-5-5", effort: "max" })

    // a model no longer offered, once what is offered is known: the default instead
    assert.deepEqual(await host.models(), STUB_MODELS)
    settings.save({ newConversationChoice: { model: "claude-gone-1", effort: "high" } })
    assert.deepEqual((await host.start("start-4")).choice, DEFAULTS)

    // a conversation there already keeps its own
    assert.deepEqual((await host.start("start-2")).choice, { model: "claude-haiku-5-5", effort: "low" })
    await host.close()
  })

  test("a Claude Code is started with the translator's principles as the book keeps them now, or with the app's own", async () => {
    const { host, sessions } = make("talk")
    await host.start("rules-1")
    await host.send("rules-1", "하나")
    await settle()
    assert.equal(sessions.opened[0]!.config.principles, TRANSLATOR_PRINCIPLES)
    writer.setPrinciples("1. 존댓말로 옮긴다.")
    try {
      await host.start("rules-2")
      await host.send("rules-2", "둘")
      await settle()
      assert.equal(sessions.opened[1]!.config.principles, "1. 존댓말로 옮긴다.")
    } finally {
      writer.setPrinciples(null)
    }
    await host.close()
  })

  test("which models there are, while no conversation's Claude Code runs: asked of one started for that alone, once for all who ask", async () => {
    let asked = 0
    let answer: (models: ModelChoice[] | null) => void = () => {}
    const { host, sessions } = make("talk", { askModels: () => { asked++; return new Promise((resolve) => { answer = resolve }) } })
    await host.start("cat-1")
    // asked twice before it has answered: one asking
    const both = Promise.all([host.models("cat-1"), host.models("cat-2")])
    answer(STUB_MODELS)
    assert.deepEqual(await both, [STUB_MODELS, STUB_MODELS])
    assert.equal(asked, 1)
    // known: not asked again, and no conversation's Claude Code was started to ask
    assert.deepEqual(await host.models("cat-1"), STUB_MODELS)
    assert.equal(asked, 1)
    assert.equal(sessions.opened.length, 0)
    // known, a model it does not offer is refused before any Claude Code has run
    await assert.rejects(host.choose("cat-1", { model: "claude-nothing-1", effort: "low" }), /not a model Claude Code offers/)
    await host.close()
  })

  test("which models there are, not answered or not read: none, said, and asked again the next time", async () => {
    let asked = 0
    const answers: (() => Promise<ModelChoice[] | null>)[] = [async () => { throw new Error("no Claude Code") }, async () => null, async () => STUB_MODELS]
    const { host } = make("talk", { askModels: () => answers[asked++]!() })
    const said = mock.method(console, "error", () => {})
    try {
      assert.equal(await host.models("cat-1"), null)
      assert.match(String(said.mock.calls[0]?.arguments.join(" ")), /models could not be asked: no Claude Code/)
      assert.equal(await host.models("cat-1"), null)
      assert.deepEqual(await host.models("cat-1"), STUB_MODELS)
      assert.equal(asked, 3)
    } finally {
      said.mock.restore()
    }
    await host.close()
  })

  test("a model that declined, answered by another for the session: the conversation's model is that one, kept and told", async () => {
    const sessions = stubSessions("talk")
    // Claude Code says it before the turn's end (not recorded: made as the SDK's types say)
    const declined = (scope: string) => ({ type: "system", subtype: "model_refusal_fallback", trigger: "refusal", direction: "retry", scope, original_model: "claude-opus-5-5", fallback_model: "claude-haiku-5-5", request_id: null, content: "…", uuid: `d-${scope}`, session_id: "s" })
    const openSession = (config: SessionConfig): Session => {
      const session = sessions.open(config)
      return { ...session, messages: (async function* () {
        for await (const message of session.messages) {
          if (message.type === "result") yield* [declined("local"), declined("session")] as unknown as SDKMessage[]
          yield message
        }
      })() }
    }
    const settings = openSettings(join(dir, "fallback", "settings.json"))
    const host = createAgentHost({ book, writer, records, settings, store: stubStore("talk"), agentDir: join(dir, "agent"), openSession, askModels: async () => STUB_MODELS })
    const heard: HostEvent[] = []
    host.watch((event) => heard.push(event))
    await host.start("fall-1")
    await host.models("fall-1")
    await host.choose("fall-1", { model: "claude-opus-5-5", effort: "max" })
    await host.send("fall-1", "하나")
    await settle()
    // a subagent's leaves it; the session's is the conversation's from now on, at the nearest effort the model can run
    const choice = { model: "claude-haiku-5-5", effort: "high" }
    assert.deepEqual((await host.open("fall-1"))!.choice, choice)
    assert.deepEqual({ ...sql.prepare("SELECT model, effort FROM agent_conversation WHERE id = 'fall-1'").get() }, choice)
    assert.deepEqual(heard.flatMap((e) => (e.type === "snapshot" && e.convId === "fall-1" ? [e.choice] : [])).at(-1), choice)
    // Claude Code was not told: it is running at it already
    assert.deepEqual(sessions.opened[0]!.chosen, [])
    // and it is not the translator's choice: a new conversation starts at the one they made
    assert.deepEqual(settings.get().lastChoice, { model: "claude-opus-5-5", effort: "max" })
    await host.close()
  })

  test("what is said goes under the uuid the page made for it: Claude Code says it back under that, and its turn is kept under it", async () => {
    const { host, sessions } = make("talk")
    await host.start("uuid-1")
    const uuid = "6f1c7a52-3d0e-4b8a-9c2f-1a2b3c4d5e6f"
    await host.send("uuid-1", "첫 장을 읽어 줘.", null, uuid)
    await settle()
    const state = (await host.open("uuid-1"))!.state
    assert.deepEqual(state.items.filter((i) => i.type === "user").map((i) => i.uuid), [uuid])
    assert.deepEqual(state.items.flatMap((i) => (i.type === "turn" ? [i.userUuid] : [])), [uuid])
    assert.deepEqual(sessions.opened[0]!.sent, ["첫 장을 읽어 줘."])
    await host.close()
  })

  test("a conversation is named from how it begins: told as it is given, without saying it is not at work, and kept", async () => {
    const { host, heard } = make("talk")
    assert.equal((await host.start("name-1")).title, null)
    await host.send("name-1", "첫 장을 읽어 줘.\n둘째 줄")
    await settle()
    // only the name: a snapshot said before Claude Code has begun would say it is not at work
    assert.deepEqual(heard.filter((e) => e.type === "titled"), [{ type: "titled", convId: "name-1", title: "첫 장을 읽어 줘." }])
    assert.equal((await host.open("name-1"))!.title, "첫 장을 읽어 줘.")
    // named once: what is said next does not rename it
    await host.send("name-1", "다음")
    await settle()
    assert.equal(heard.filter((e) => e.type === "titled").length, 1)
    await host.close()
  })

  test("each model's week the running Claude Code leaves out is asked once of one started for it, then kept", async () => {
    const week = { label: "Current week (all models)", percent: 49, resetsAt: "2026-12-06T23:00:00+00:00" }
    const fable = { label: "Current week (Fable)", percent: 58, resetsAt: "2026-12-06T23:00:00+00:00" }
    const sessions = stubSessions("talk")
    // as one in the middle of a conversation answers: from what it has kept, each model's week not said
    let answer: Plan = { windows: [week], scoped: null }
    const openSession = (config: SessionConfig): Session => ({ ...sessions.open(config), planUsage: async () => answer })
    let asked = 0
    const host = createAgentHost({ book, writer, records, store: stubStore("talk"), agentDir: join(dir, "agent"), openSession, askPlan: async () => { asked++; return { windows: [week], scoped: [fable] } } })
    await host.start("plan-1")
    await host.send("plan-1", "하나")
    await settle()
    const labels = async () => (await host.usage("plan-1")).plan?.windows.map((w) => w.label)
    assert.deepEqual(await labels(), ["Current week (all models)", "Current week (Fable)"])
    assert.equal(asked, 1)
    // known now: shown as last known, not asked again
    assert.deepEqual(await labels(), ["Current week (all models)", "Current week (Fable)"])
    assert.equal(asked, 1)
    // said by the running one: as it says; said empty: none
    answer = { windows: [week], scoped: [{ ...fable, percent: 61 }] }
    assert.deepEqual((await host.usage("plan-1")).plan?.windows.at(-1)?.percent, 61)
    answer = { windows: [week], scoped: [] }
    assert.deepEqual(await labels(), ["Current week (all models)"])
    answer = { windows: [week], scoped: null }
    assert.deepEqual(await labels(), ["Current week (all models)"])
    assert.equal(asked, 1)
    await host.close()
  })

  test("each model's week that cannot be asked is left out, and the rest is shown", async () => {
    const sessions = stubSessions("talk")
    const openSession = (config: SessionConfig): Session => ({ ...sessions.open(config), planUsage: async () => ({ windows: [{ label: "Current week (all models)", percent: 49, resetsAt: null }], scoped: null }) })
    const said = mock.method(console, "error", () => {})
    const host = createAgentHost({ book, writer, records, store: stubStore("talk"), agentDir: join(dir, "agent"), openSession, askPlan: async () => { throw new Error("no Claude Code") } })
    try {
      await host.start("plan-2")
      await host.send("plan-2", "하나")
      await settle()
      assert.deepEqual((await host.usage("plan-2")).plan?.windows.map((w) => w.label), ["Current week (all models)"])
      assert.match(String(said.mock.calls[0]?.arguments.join(" ")), /week of the plan could not be asked: no Claude Code/)
    } finally {
      said.mock.restore()
      await host.close()
    }
  })

  test("what Claude Code cannot answer of how much is used is none, and the rest is answered", async () => {
    const sessions = stubSessions("talk")
    const store = stubStore("talk")
    const openSession = (config: SessionConfig): Session => ({ ...sessions.open(config), planUsage: async () => { throw new Error("the usage endpoint is down") } })
    const host = createAgentHost({ book, writer, records, store, agentDir: join(dir, "agent"), openSession })
    await host.start("use-3")
    await host.send("use-3", "하나")
    await settle()
    assert.deepEqual(await host.usage("use-3"), { context: STUB_CONTEXT, plan: null })
    await host.close()
  })

  test("a message within the idle time keeps the same Claude Code, and its time starts over from the new turn's end", async (t) => {
    clocked(t)
    const { host, sessions } = make("talk", { idleMs: 120 })
    await host.start("idle-2")
    await host.send("idle-2", "하나")
    await ran()
    await elapse(t, 70)
    await host.send("idle-2", "둘")
    await ran()
    await elapse(t, 119)
    // 189 ms since the first turn's end, 119 since the second's
    assert.equal(sessions.opened.length, 1)
    assert.equal(sessions.opened[0]!.closed, false)
    assert.deepEqual(sessions.opened[0]!.sent, ["하나", "둘"])
    await elapse(t, 1)
    assert.equal(sessions.opened[0]!.closed, true)
    await host.close()
  })

  test("a message sent while an idle Claude Code is ending is not lost: it waits, and goes to the next on the same session", async (t) => {
    clocked(t)
    const { host, sessions } = make("talk", { idleMs: 30, closingMs: 150 })
    await host.start("idle-3")
    await host.send("idle-3", "하나")
    await ran()
    const sessionId = (await host.open("idle-3"))!.state.sessionId
    await elapse(t, 30) // idle long enough: ending, which takes 150 ms
    assert.equal(sessions.opened[0]!.closed, false, "still ending")
    const sending = host.send("idle-3", "둘")
    await ran()
    assert.equal(sessions.opened.length, 1, "it waits for the one ending")
    await elapse(t, 150)
    await sending
    await ran()
    assert.equal(sessions.opened[0]!.closed, true)
    assert.deepEqual(sessions.opened[0]!.sent, ["하나"], "nothing went to the one ending")
    assert.equal(sessions.opened.length, 2)
    assert.equal(sessions.opened[1]!.config.resume, sessionId)
    assert.deepEqual(sessions.opened[1]!.sent, ["둘"])
    assert.equal(await turns(host, "idle-3"), 2)
    // the next one takes as long to end
    const closing = host.close()
    await elapse(t, 150)
    await closing
  })

  test("a turn that ended for want of a sign-in ends its Claude Code at once: the next message starts one with the sign-in as it is then", async () => {
    const { host, sessions } = make("nologin")
    await host.start("auth-1")
    await host.send("auth-1", "안녕")
    await settle()
    const turn = (await host.open("auth-1"))!.state.items.at(-1)
    assert.ok(turn?.type === "turn" && turn.reason === "authentication_failed")
    assert.equal(sessions.opened[0]!.closed, true, "ended without waiting for the idle time")
    await host.send("auth-1", "다시")
    await settle()
    assert.equal(sessions.opened.length, 2)
    assert.deepEqual(sessions.opened[1]!.sent, ["다시"])
    await host.close()
  })

  test("a host that closes leaves no idle time running behind it", async (t) => {
    clocked(t)
    const { host, sessions } = make("talk", { idleMs: 60 })
    await host.start("idle-4")
    await host.send("idle-4", "하나")
    await ran()
    await host.close()
    assert.equal(sessions.opened[0]!.closed, true)
    await elapse(t, 120)
    assert.equal(sessions.opened.length, 1, "nothing started again")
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
  const make = async (name: "write" | "refuse" | "edit" | "term" | "note", { idleMs, breakRecords }: { idleMs?: number; breakRecords?: (records: Records) => Records } = {}) => {
    const path = await fixtureBook(join(dir, `book-${n++}.db`))
    const book = openBook(path)
    const writer = openWriter(path)
    const records = openRecords(path)
    const sql = new DatabaseSync(path, { readOnly: true })
    open.push(book, writer, records, sql)
    const sessions = stubSessions(name)
    const store = stubStore(name)
    const host = createAgentHost({ book, writer, records: breakRecords ? breakRecords(records) : records, store, agentDir: join(dir, "agent"), openSession: sessions.open, ...(idleMs !== undefined && { idleMs }) })
    const heard: HostEvent[] = []
    host.watch((event) => heard.push(event))
    /** The answers kept, oldest first, what was sent and shown read back from their JSON. */
    const decisions = () => sql.prepare("SELECT tool_use_id, conversation_id, model, tool, decision, asked, input, preview, segment_id, base_version FROM agent_decision ORDER BY id").all()
      .map(({ tool_use_id, conversation_id, model, tool, decision, asked, input, preview, segment_id, base_version }) => ({ tool_use_id, conversation_id, model, tool, decision, asked, segment_id, base_version, input: JSON.parse(String(input)) as Record<string, unknown>, preview: JSON.parse(String(preview)) as Ask["preview"] }))
    const target = (id: number) => sql.prepare("SELECT target_text FROM segment WHERE id = ?").get(id)?.target_text
    const ops = () => sql.prepare("SELECT name, actor, tool_use_id, segment_ids FROM ops ORDER BY id").all().map((r) => ({ ...r }))
    /** What Claude proposed, and what became of it (docs/proposals.md §4). */
    const proposals = () => sql.prepare("SELECT target, segment_id, note_id, after, quote, origin, state, resolution FROM proposal ORDER BY id").all().map((r) => ({ ...r }))
    const whose = () => sql.prepare("SELECT tool_use_id, conversation_id, model FROM ops ORDER BY id").all().map((r) => ({ ...r }))
    const asks = () => heard.flatMap((e) => (e.type === "ask" ? [e.ask] : []))
    const tools = async (convId: string) => (await host.open(convId))!.state.items.flatMap((i) => (i.type === "tool" && WRITE_TOOLS.includes(i.name) ? [i] : []))
    const glossary = (term: string) => ({ ...sql.prepare("SELECT translation, aliases, kind FROM glossary WHERE term = ?").get(term) })
    const note = (id: number) => ({ ...sql.prepare("SELECT segment_id, kind, tgt_exact, body_target FROM note WHERE id = ?").get(id) })
    const notesOf = (segmentId: number) => sql.prepare("SELECT id, kind, tgt_exact, body_target FROM note WHERE segment_id = ? ORDER BY id").all(segmentId).map((r) => ({ ...r }))
    return { host, writer, sessions, heard, target, ops, proposals, whose, decisions, asks, tools, glossary, note, notesOf }
  }

  test("a write waits for the translator: what it would do is shown and proposed, nothing is written, and Claude Code hears nothing until the answer; allowed, it is taken as the translator's", async () => {
    const { host, heard, target, ops, proposals, asks, tools } = await make("write")
    await host.start("c")
    await host.send("c", "¶3을 옮겨서 넣어 줘.")
    await settle()
    assert.equal(asks().length, 1)
    const ask = asks()[0]!
    assert.equal(ask.tool, "set_translation")
    assert.deepEqual({ ...ask.preview, after: "" }, { kind: "translation", segmentId: 3, before: "", after: "", status: "untranslated", demoted: false })
    assert.ok(translationOf(ask).after.length > 10)
    // the question is about the tool call the conversation shows, still running
    assert.deepEqual((await tools("c")).map((t) => [t.id, t.status]), [[ask.toolUseId, "running"]])
    assert.deepEqual((await host.open("c"))!.asks, [ask])
    assert.equal((await host.open("c"))!.working, true)
    assert.equal(target(3), null)
    // the card is the proposal: Claude's, under the tool call, waiting
    assert.deepEqual(ops(), [{ name: "propose", actor: "agent", tool_use_id: ask.toolUseId, segment_ids: "[3]" }])
    assert.deepEqual(proposals().map((p) => [p.target, p.segment_id, p.origin, p.state]), [["translation", 3, "chat", "open"]])
    assert.deepEqual(heard.filter((e) => e.type === "asked"), [])

    assert.equal(host.answer("c", ask.toolUseId, "allow"), true)
    await settle()
    assert.deepEqual(heard.filter((e) => e.type === "asked"), [{ type: "asked", convId: "c", toolUseId: ask.toolUseId, decision: "allow" }])
    assert.equal(target(3), translationOf(ask).after)
    // taken as the translator's answer on the card, under its tool call: the conversation's to take back
    assert.deepEqual(ops(), [
      { name: "propose", actor: "agent", tool_use_id: ask.toolUseId, segment_ids: "[3]" },
      { name: "acceptProposal", actor: "translator", tool_use_id: ask.toolUseId, segment_ids: "[3]" },
    ])
    assert.deepEqual(proposals().map((p) => [p.state, p.resolution]), [["done", "accepted"]])
    assert.deepEqual((await tools("c")).map((t) => t.status), ["done"])
    assert.deepEqual((await host.open("c"))!.asks, [])
    assert.equal((await host.open("c"))!.working, false)
    assert.equal(host.answer("c", ask.toolUseId, "allow"), false, "answered once")
    await host.close()
  })

  test("a write is kept with its conversation and the model that ran then: a model chosen later is the later writes' alone", async () => {
    const { host, sessions, asks, whose } = await make("write")
    await host.start("c")
    await host.send("c", "¶3을 옮겨서 넣어 줘.")
    await settle()
    const first = asks()[0]!.toolUseId
    host.answer("c", first, "allow")
    await settle()
    // the proposal is Claude's, in its conversation at its model; the taking is the translator's
    const taken = (id: string) => ({ tool_use_id: id, conversation_id: null, model: null })
    assert.deepEqual(whose(), [{ tool_use_id: first, conversation_id: "c", model: DEFAULTS.model }, taken(first)])
    await host.choose("c", { model: "claude-haiku-5-5", effort: "low" })
    const { config } = sessions.opened[0]!
    allowed({ book: config.book, writer: config.writer, by: config.by }, "set_translation", { id: 4, text: "번역", expectVersion: 4 }, "toolu_later")
    assert.deepEqual(whose(), [{ tool_use_id: first, conversation_id: "c", model: DEFAULTS.model }, taken(first), { tool_use_id: "toolu_later", conversation_id: "c", model: "claude-haiku-5-5" }, taken("toolu_later")])
    await host.close()
  })

  test("some words changed: the question shows the translation before and after, and what is written is that", async () => {
    const { host, target, ops, proposals, asks, tools } = await make("edit")
    const before = String(FIXTURE_PARAGRAPHS[1]!.target)
    await host.start("c")
    await host.send("c", "¶2에서 '등불'을 '가로등'으로만 바꿔 줘.")
    await settle()
    const ask = asks()[0]!
    assert.deepEqual(ask, { toolUseId: ask.toolUseId, tool: "edit_translation", preview: { kind: "translation", segmentId: 2, before, after: before.replace("등불", "가로등"), status: "draft", demoted: false } })
    assert.equal(target(2), before, "not yet written")
    host.answer("c", ask.toolUseId, "allow")
    await settle()
    assert.equal(target(2), translationOf(ask).after)
    assert.deepEqual(ops().map((o) => [o.name, o.actor, o.tool_use_id]), [["propose", "agent", ask.toolUseId], ["acceptProposal", "translator", ask.toolUseId]])
    // the words the edit put in, to be shown
    assert.deepEqual(proposals().map((p) => [p.quote, p.resolution]), [["가로등", "accepted"]])
    assert.deepEqual((await tools("c")).map((t) => [t.name, t.status]), [["mcp__fitz__edit_translation", "done"]])
    await host.close()
  })

  test("what the book's rules turn off is refused unasked, with why — a draft told from a change — from the next write after the rule changes", async () => {
    const { host, writer, sessions, asks, decisions, target } = await make("write")
    await host.start("c")
    await host.send("c", "¶3을 옮겨서 넣어 줘.")
    await settle()
    host.answer("c", asks()[0]!.toolUseId, "allow")
    await settle()
    const signal = new AbortController().signal
    const use = (tool: string, input: Record<string, unknown>, id: string) => sessions.opened[0]!.config.ask!(tool, input, { signal, toolUseID: id, requestId: id })
    const refused = async (tool: string, input: Record<string, unknown>, id: string, why: RegExp) => {
      const answer = await use(tool, input, id)
      assert.ok(answer?.behavior === "deny" && why.test(answer.message), `${tool} refused: ${JSON.stringify(answer)}`)
    }
    // drafts off: a translation where a paragraph has none is refused unasked; a change to one there is, still asked
    writer.execute("setAiRules", { draft: "off" })
    await refused("mcp__fitz__set_translation", { id: 4, text: "번역", expectVersion: 4 }, "toolu_draft", /not let Claude write a translation where a paragraph has none/)
    const changing = use("mcp__fitz__edit_translation", { id: 2, quote: "등불", replacement: "가로등", expectVersion: 2 }, "toolu_phrase")
    await settle()
    assert.equal(asks().at(-1)!.toolUseId, "toolu_phrase")
    host.answer("c", "toolu_phrase", "deny")
    await changing
    // a change, notes, the glossary and the web off: each refused unasked
    writer.execute("setAiRules", { phrase: "off", note: "off", glossary: "off", web: "off" })
    await refused("mcp__fitz__edit_translation", { id: 2, quote: "등불", replacement: "가로등", expectVersion: 2 }, "toolu_p", /change a translation/)
    await refused("mcp__fitz__add_translator_note", { id: 2, quote: "등불", body: "가스등이었다.", expectVersion: 2 }, "toolu_n", /write notes/)
    await refused("mcp__fitz__set_glossary_term", { term: "inspector", translation: "감독관", expectTranslation: "감찰관" }, "toolu_g", /change the glossary/)
    await refused("WebSearch", { query: "harbor gas lamps 1912" }, "toolu_w", /use the web/)
    // nobody was asked: nothing of them is kept as an answer
    assert.deepEqual(asks().length, 2)
    assert.deepEqual(decisions().map((d) => d.decision), ["allow", "deny"])
    assert.equal(target(4), null)
    await host.close()
  })

  test("a glossary term the rules let in unasked is set as Claude's, kept as allowed and not asked", async () => {
    const { host, writer, ops, asks, decisions, glossary } = await make("term")
    writer.execute("setAiRules", { glossary: "auto" })
    await host.start("t")
    await host.send("t", "용어집에서 inspector의 확정 표기를 '감독관'으로 바꿔 줘.")
    await settle()
    assert.deepEqual(asks(), [])
    assert.equal(glossary("inspector").translation, "감독관")
    assert.deepEqual(ops().at(-1), { name: "setGlossaryTerm", actor: "agent", tool_use_id: decisions()[0]!.tool_use_id, segment_ids: "[]" })
    assert.deepEqual(decisions().map((d) => [d.tool, d.decision, d.asked]), [["set_glossary_term", "allow", 0]])
    await host.close()
  })

  test("a read-only conversation writes nothing — the glossary's unasked term neither — and asks nobody; the mode is the conversation's, told to every page", async () => {
    const { host, writer, heard, asks, target, sessions } = await make("write")
    writer.execute("setAiRules", { glossary: "auto" })
    await host.start("c")
    await host.start("d")
    host.mode("c", "read")
    const told = heard.filter((e) => e.type === "snapshot" && e.convId === "c").at(-1)
    assert.ok(told?.type === "snapshot" && told.mode === "read", "every page is told")
    assert.equal((await host.open("d"))!.mode, "ask")
    await host.send("c", "¶3을 옮겨서 넣어 줘.")
    await settle()
    assert.deepEqual(asks(), [])
    assert.equal(target(3), null)
    const signal = new AbortController().signal
    const ask = sessions.opened[0]!.config.ask!
    const term = await ask("mcp__fitz__set_glossary_term", { term: "inspector", translation: "감독관", expectTranslation: "감찰관" }, { signal, toolUseID: "toolu_g", requestId: "r" })
    assert.ok(term?.behavior === "deny" && /read-only/.test(term.message))
    // back at ask, the next write is asked about
    host.mode("c", "ask")
    const waiting = ask("mcp__fitz__set_translation", { id: 4, text: "번역", expectVersion: 4 }, { signal, toolUseID: "toolu_s", requestId: "r2" })
    await settle()
    assert.deepEqual(asks().map((a) => a.toolUseId), ["toolu_s"])
    host.answer("c", "toolu_s", "deny")
    await waiting
    await host.close()
  })

  test("a conversation that queues: what Claude would write goes into the translator's proposals unasked, nothing is written, nobody is asked; from the next write after the mode changes", async () => {
    const { host, writer, sessions, heard, asks, target, ops, proposals, decisions } = await make("write")
    await host.start("q")
    host.mode("q", "queue")
    const told = heard.filter((e) => e.type === "snapshot" && e.convId === "q").at(-1)
    assert.ok(told?.type === "snapshot" && told.mode === "queue", "every page is told")
    await host.send("q", "¶3을 옮겨서 넣어 줘.")
    await settle()
    assert.deepEqual(asks(), [])
    assert.equal(target(3), null, "nothing is written")
    assert.deepEqual(ops().map((o) => [o.name, o.actor]), [["propose", "agent"]])
    assert.deepEqual(proposals().map((p) => [p.target, p.segment_id, p.origin, p.state]), [["translation", 3, "chat", "open"]])
    assert.deepEqual(decisions(), [], "no card, no answer to keep: the proposal is the record")
    assert.equal((await host.open("q"))!.working, false, "Claude went on to the end of its turn")

    const { config } = sessions.opened[0]!
    const signal = new AbortController().signal
    const use = (tool: string, input: Record<string, unknown>, id: string) => config.ask!(tool, input, { signal, toolUseID: id, requestId: id })
    // the tool is told it was queued, once
    assert.equal((await use("mcp__fitz__set_translation", { id: 4, text: "번역", expectVersion: 4 }, "toolu_q"))?.behavior, "allow")
    assert.deepEqual([config.queued!("toolu_q"), config.queued!("toolu_q")], [true, false])
    // what the book's rules turn off is refused, and the glossary they let in goes in as before, unproposed
    writer.execute("setAiRules", { draft: "off", glossary: "auto" })
    const off = await use("mcp__fitz__set_translation", { id: 5, text: "번역", expectVersion: 5 }, "toolu_off")
    assert.ok(off?.behavior === "deny" && /write a translation where a paragraph has none/.test(off.message))
    assert.equal((await use("mcp__fitz__set_glossary_term", { term: "inspector", translation: "감독관", expectTranslation: "감찰관" }, "toolu_auto"))?.behavior, "allow")
    assert.equal(config.queued!("toolu_auto"), false)
    assert.equal(proposals().length, 2)
    // back at ask, the next write is asked about
    host.mode("q", "ask")
    const waiting = use("mcp__fitz__edit_translation", { id: 2, quote: "등불", replacement: "가로등", expectVersion: 2 }, "toolu_ask")
    await settle()
    assert.deepEqual(asks().map((a) => a.toolUseId), ["toolu_ask"])
    host.answer("q", "toolu_ask", "deny")
    await waiting
    await host.close()
  })

  test("what Claude finds goes into the wiki's inbox unasked, kept as no answer — unless the rules turn the inbox off or the conversation is read-only", async () => {
    const { host, writer, sessions, asks, decisions } = await make("write")
    await host.start("c")
    await host.send("c", "¶3을 옮겨서 넣어 줘.")
    await settle()
    host.answer("c", asks()[0]!.toolUseId, "deny")
    await settle()
    const signal = new AbortController().signal
    const use = (id: string) => sessions.opened[0]!.config.ask!("mcp__fitz__add_finding", { text: "마라는 장부를 맡았다.", evidence: [{ kind: "book", segmentId: 3, quote: "Mara kept the ledger." }], segmentId: 3, chapterId: null, parentId: null }, { signal, toolUseID: id, requestId: id })
    assert.equal((await use("toolu_f1"))?.behavior, "allow")
    writer.execute("setAiRules", { wiki: "off" })
    const off = await use("toolu_f2")
    assert.ok(off?.behavior === "deny" && /put anything in the wiki's inbox/.test(off.message))
    writer.execute("setAiRules", { wiki: "on" })
    host.mode("c", "read")
    const read = await use("toolu_f3")
    assert.ok(read?.behavior === "deny" && /read-only/.test(read.message))
    // nobody was asked: only the recording's write, declined, is an answer
    assert.equal(asks().length, 1)
    assert.deepEqual(decisions().map((d) => d.decision), ["deny"])
    await host.close()
  })

  test("a translation is checked before the translator is asked: what the checks would find goes with the question, and nothing when they find nothing", async () => {
    const { host, sessions, asks } = await make("write")
    await host.start("c")
    await host.send("c", "¶3을 옮겨서 넣어 줘.")
    await settle()
    assert.equal(asks()[0]!.findings, undefined, "¶3 has no term of the glossary")
    const ask = sessions.opened[0]!.config.ask!
    const signal = new AbortController().signal
    // ¶5 has “inspector”, agreed as 감찰관
    void ask("mcp__fitz__set_translation", { id: 5, text: "검사관이 마침내 왔다.", expectVersion: 5 }, { signal, toolUseID: "toolu_w", requestId: "r1" })
    void ask("mcp__fitz__set_translation", { id: 5, text: "감찰관이 마침내 왔다.", expectVersion: 5 }, { signal, toolUseID: "toolu_r", requestId: "r2" })
    await settle()
    assert.deepEqual(asks().find((a) => a.toolUseId === "toolu_w")!.findings, [{ segmentId: 5, kind: "term", term: "inspector", forms: ["감찰관"] }])
    assert.equal(asks().find((a) => a.toolUseId === "toolu_r")!.findings, undefined)
    await host.close()
  })

  test("a glossary term Claude would set waits for the translator, shown as it is and as it would be, proposed; allowed, it is taken as the translator's", async () => {
    const { host, ops, proposals, asks, glossary } = await make("term")
    await host.start("t")
    await host.send("t", "용어집에서 inspector의 확정 표기를 '감독관'으로 바꿔 줘.")
    await settle()
    const ask = asks()[0]!
    assert.deepEqual(ask.preview, { kind: "term", term: "inspector", before: { translation: "감찰관", aliases: "", kind: "other" }, after: { translation: "감독관", aliases: "", kind: "other" } })
    assert.equal(glossary("inspector").translation, "감찰관", "nothing set before the answer")
    host.answer("t", ask.toolUseId, "allow")
    await settle()
    assert.equal(glossary("inspector").translation, "감독관")
    assert.deepEqual(ops(), [{ name: "propose", actor: "agent", tool_use_id: ask.toolUseId, segment_ids: "[]" }, { name: "acceptProposal", actor: "translator", tool_use_id: ask.toolUseId, segment_ids: "[]" }])
    assert.deepEqual(proposals().map((p) => [p.target, p.state]), [["term", "done"]])
    await host.close()
  })

  test("notes Claude would write wait for the translator one by one, each shown as it would be and proposed; allowed, each is taken as the translator's", async () => {
    const { host, ops, proposals, asks, note, notesOf } = await make("note")
    await host.start("n")
    await host.send("n", "¶2의 저자 주를 옮기고, '등불'에 역주를 달아 줘.")
    await settle()
    const [translate] = asks()
    assert.deepEqual(translate!.preview, { kind: "note", segmentId: 2, noteId: 1, noteKind: "author", quote: null, source: "The quay's lamps were lit by gas until 1912.", before: null, after: "부두의 등불은 1912년까지 가스등으로 켜졌다." })
    host.answer("n", translate!.toolUseId, "allow")
    await settle()
    assert.equal(note(1).body_target, "부두의 등불은 1912년까지 가스등으로 켜졌다.")
    const add = asks()[1]!
    assert.deepEqual(add.preview, { kind: "note", segmentId: 2, noteId: null, noteKind: "translator", quote: "등불", source: null, before: null, after: "이 시절 부두의 등불은 가스등이었다." })
    assert.equal(notesOf(2).length, 1, "nothing added before the answer")
    host.answer("n", add.toolUseId, "allow")
    await settle()
    assert.deepEqual(notesOf(2).at(-1), { id: notesOf(2).at(-1)!.id, kind: "translator", tgt_exact: "등불", body_target: "이 시절 부두의 등불은 가스등이었다." })
    assert.deepEqual(ops().map((o) => [o.name, o.actor, o.tool_use_id]), [
      ["propose", "agent", translate!.toolUseId], ["acceptProposal", "translator", translate!.toolUseId],
      ["propose", "agent", add.toolUseId], ["acceptProposal", "translator", add.toolUseId],
    ])
    assert.deepEqual(proposals().map((p) => [p.target, p.note_id, p.segment_id, p.quote, p.state]), [["note", 1, null, null, "done"], ["new_note", notesOf(2).at(-1)!.id, 2, "등불", "done"]])
    await host.close()
  })

  test("a glossary term the translator declines to let Claude set stays as it was; what Claude proposed is turned down", async () => {
    const { host, ops, proposals, asks, glossary } = await make("term")
    await host.start("t2")
    await host.send("t2", "용어집에서 inspector의 확정 표기를 '감독관'으로 바꿔 줘.")
    await settle()
    host.answer("t2", asks()[0]!.toolUseId, "deny")
    await settle()
    assert.equal(glossary("inspector").translation, "감찰관")
    assert.deepEqual(ops().map((o) => [o.name, o.actor]), [["propose", "agent"], ["rejectProposal", "translator"]])
    assert.deepEqual(proposals().map((p) => [p.target, p.state]), [["term", "canceled"]])
    await host.close()
  })

  test("a write the translator declines is not made, and Claude is told so; what it proposed is turned down, as their answer on the card", async () => {
    const { host, heard, target, ops, proposals, asks, tools } = await make("refuse")
    await host.start("c")
    await host.send("c", "¶5를 옮겨서 넣어 줘.")
    await settle()
    const ask = asks()[0]!
    assert.equal(translationOf(ask).segmentId, 5)
    host.answer("c", ask.toolUseId, "deny")
    await settle()
    assert.deepEqual(heard.filter((e) => e.type === "asked").map((e) => e.type === "asked" && e.decision), ["deny"])
    assert.equal(target(5), null)
    assert.deepEqual(ops().map((o) => [o.name, o.actor, o.tool_use_id]), [["propose", "agent", ask.toolUseId], ["rejectProposal", "translator", ask.toolUseId]])
    assert.deepEqual(proposals().map((p) => [p.state, p.resolution]), [["canceled", "rejected"]])
    const [tool] = await tools("c")
    assert.deepEqual([tool!.status, tool!.result], ["error", "The translator declined this. Do not try it another way; ask, or carry on without it."])
    assert.equal((await host.open("c"))!.working, false)
    await host.close()
  })

  test("a declined write stays in the book: what Claude proposed, on which version of the paragraph, in which conversation and by which model", async () => {
    const { host, target, ops, proposals, asks, decisions } = await make("refuse")
    await host.start("c")
    await host.send("c", "¶5를 옮겨서 넣어 줘.")
    await settle()
    const ask = asks()[0]!
    assert.deepEqual(decisions(), [], "nothing is kept until there is an answer")
    host.answer("c", ask.toolUseId, "deny")
    await settle()
    assert.equal(target(5), null)
    assert.deepEqual(ops().map((o) => o.name), ["propose", "rejectProposal"])
    // and as a proposal turned down, its whole text
    assert.deepEqual(proposals().map((p) => [p.segment_id, p.state, JSON.parse(String(p.after)).content.map((b: { content: { text: string }[] }) => b.content[0]!.text).join("\n")]), [[5, "canceled", translationOf(ask).after]])
    const [kept] = decisions()
    assert.equal(decisions().length, 1)
    assert.deepEqual({ ...kept, input: null, preview: null }, { tool_use_id: ask.toolUseId, conversation_id: "c", model: DEFAULTS.model, tool: "set_translation", decision: "deny", asked: 1, input: null, preview: null, segment_id: 5, base_version: 5 })
    assert.deepEqual(kept!.preview, ask.preview, "as the card showed it")
    assert.ok(translationOf(ask).after.length > 10 && kept!.input.text === translationOf(ask).after, "the words proposed, as Claude sent them")
    assert.equal(kept!.input.id, 5)
    await host.close()
  })

  test("an allowed write is kept with its answer too, under the tool call its change carries; a glossary term's is about no paragraph", async () => {
    const written = await make("write")
    await written.host.start("c")
    await written.host.send("c", "¶3을 옮겨서 넣어 줘.")
    await settle()
    written.host.answer("c", written.asks()[0]!.toolUseId, "allow")
    await settle()
    assert.deepEqual(written.decisions().map((d) => [d.tool_use_id, d.decision, d.asked, d.segment_id, d.base_version]), [[written.ops()[0]!.tool_use_id, "allow", 1, 3, 3]])
    await written.host.close()

    const term = await make("term")
    await term.host.start("t")
    await term.host.send("t", "용어집에서 inspector의 확정 표기를 '감독관'으로 바꿔 줘.")
    await settle()
    term.host.answer("t", term.asks()[0]!.toolUseId, "allow")
    await settle()
    assert.deepEqual(term.decisions().map((d) => [d.tool, d.decision, d.segment_id, d.base_version, d.preview]), [["set_glossary_term", "allow", null, null, term.asks()[0]!.preview]])
    await term.host.close()
  })

  test("a question withdrawn is kept as cancelled; a write refused before anyone was asked is not kept", async () => {
    const { host, sessions, asks, decisions } = await make("write")
    await host.start("c")
    await host.send("c", "¶3을 옮겨서 넣어 줘.")
    await settle()
    const ask = asks()[0]!
    await host.stop("c")
    await settle()
    assert.deepEqual(decisions().map((d) => [d.tool_use_id, d.decision, d.asked]), [[ask.toolUseId, "cancelled", 1]])
    // a version Claude did not read: refused with the reason, nobody asked, nothing to keep
    const refused = await sessions.opened[0]!.config.ask!("mcp__fitz__set_translation", { id: 4, text: "번역", expectVersion: 999 }, { signal: new AbortController().signal, toolUseID: "toolu_stale", requestId: "r1" })
    assert.equal(refused?.behavior, "deny")
    assert.equal(decisions().length, 1)
    await host.close()
  })

  test("an answer that cannot be kept is told, and the write is made all the same", async () => {
    const { host, heard, target, asks, decisions } = await make("write", { breakRecords: (records) => ({ ...records, addDecision: () => { throw new Error("the disk is full") } }) })
    await host.start("c")
    await host.send("c", "¶3을 옮겨서 넣어 줘.")
    await settle()
    host.answer("c", asks()[0]!.toolUseId, "allow")
    await settle()
    assert.ok(String(target(3)).length > 10, "the translator's answer stands")
    assert.deepEqual(heard.flatMap((e) => (e.type === "error" ? [e.message] : [])), ["The answer to a write Claude asked to make could not be kept: the disk is full"])
    assert.deepEqual(decisions(), [])
    await host.close()
  })

  test("a turn stopped while a write waits: the question is withdrawn and nothing is written; what Claude proposed waits for the translator", async () => {
    const { host, sessions, heard, target, ops, proposals, asks } = await make("write")
    await host.start("c")
    await host.send("c", "¶3을 옮겨서 넣어 줘.")
    await settle()
    const ask = asks()[0]!
    await host.stop("c")
    await settle()
    assert.deepEqual(heard.filter((e) => e.type === "asked"), [{ type: "asked", convId: "c", toolUseId: ask.toolUseId, decision: "cancelled" }])
    assert.equal(sessions.opened[0]!.interrupted, 1)
    assert.equal(target(3), null)
    assert.deepEqual(ops().map((o) => o.name), ["propose"])
    assert.deepEqual(proposals().map((p) => p.state), ["open"])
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

  test("a Claude Code waiting for the translator's answer is not ended, however long it waits", async () => {
    const { host, sessions, asks } = await make("write", { idleMs: 30 })
    await host.start("c-idle")
    await host.send("c-idle", "¶3을 옮겨서 넣어 줘.")
    await settle()
    assert.equal(asks().length, 1)
    await new Promise((resolve) => setTimeout(resolve, 100))
    assert.equal(sessions.opened[0]!.closed, false)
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

describe("the checks of a turn, and its verdict", () => {
  let dir: string
  let n = 0
  const open: { close: () => void }[] = []
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-host-checks-")) })
  after(() => {
    for (const o of open) o.close()
    rmSync(dir, { recursive: true, force: true })
  })

  const library = async () => {
    const path = await fixtureBook(join(dir, `book-${n++}.db`))
    const book = openBook(path)
    const writer = openWriter(path)
    const records = openRecords(path)
    const sql = new DatabaseSync(path, { readOnly: true })
    open.push(book, writer, records, sql)
    const kept = () => sql.prepare("SELECT checks FROM agent_turn ORDER BY rowid").all().map((r) => (r.checks === null ? null : JSON.parse(String(r.checks)) as Checks))
    /** The versions these paragraphs are at now, by id: a verdict's, when nothing has changed them since. */
    const at = (...ids: number[]) => Object.fromEntries(ids.map((id) => [id, book.getSegments([id])[0]!.version]))
    return { path, book, writer, records, kept, at }
  }
  /** A host on a recording; what Claude asks to write is answered by `answers`, then allowed. */
  const make = async (name: string, { answers = [], with: more = {} }: { answers?: ("allow" | "deny")[]; with?: Partial<BookReader> } = {}) => {
    const lib = await library()
    const sessions = stubSessions(name)
    const store = stubStore(name)
    const host = createAgentHost({ ...lib, book: { ...lib.book, ...more }, store, agentDir: join(dir, "agent"), openSession: sessions.open })
    const heard: HostEvent[] = []
    host.watch((event) => {
      heard.push(event)
      if (event.type === "ask") queueMicrotask(() => host.answer(event.convId, event.ask.toolUseId, answers.shift() ?? "allow"))
    })
    const verdicts = async (convId: string) => (await host.open(convId))!.state.items.flatMap((i) => (i.type === "turn" ? [i.checks] : []))
    return { ...lib, host, sessions, store, heard, verdicts }
  }
  const missing = { segmentId: 5, kind: "term", term: "inspector", forms: ["감찰관"] }

  test("what is wrong goes back, the same turn going on; put right, the verdict is that nothing is wrong", async () => {
    const { host, heard, kept, verdicts, book, at } = await make("check")
    await host.start("c")
    await host.send("c", "¶5를 옮겨서 넣어 줘.")
    await settle()
    const verdict = { checked: [5], rounds: [[missing], []], versions: at(5) }
    assert.deepEqual(await verdicts("c"), [verdict], "one turn, one verdict")
    assert.deepEqual(kept(), [verdict], "kept with the turn")
    assert.ok(book.getSegments([5])[0]!.targetText!.includes("감찰관"))
    // a page that followed is given the verdict: the turn's end, then the conversation with the verdict in it
    const last = heard.slice(-2)
    assert.ok(last[0]?.type === "message" && (last[0].message as { type: string }).type === "result")
    assert.ok(last[1]?.type === "snapshot" && last[1].convId === "c")
    const turn = last[1].state.items.at(-1)
    assert.ok(turn?.type === "turn" && turn.reason === "completed")
    assert.deepEqual(turn.checks, verdict)
    await host.close()
  })

  test("left as it is by Claude, it is not sent back again: what is left is the verdict", async () => {
    const { host, kept, verdicts, at } = await make("leave")
    await host.start("c")
    await host.send("c", "¶5를 옮겨 줘.")
    await settle()
    assert.deepEqual(await verdicts("c"), [{ checked: [5], rounds: [[missing], [missing]], versions: at(5) }])
    assert.deepEqual(kept(), await verdicts("c"))
    await host.close()
  })

  test("the fix declined by the translator, it is not sent back again: what is left is the verdict", async () => {
    const { host, verdicts, book, at } = await make("check", { answers: ["allow", "deny"] })
    await host.start("c")
    await host.send("c", "¶5를 옮겨서 넣어 줘.")
    await settle()
    assert.deepEqual(await verdicts("c"), [{ checked: [5], rounds: [[missing], [missing]], versions: at(5) }])
    assert.ok(!book.getSegments([5])[0]!.targetText!.includes("감찰관"), "declined, it is not written")
    await host.close()
  })

  test("nothing wrong is a verdict; a turn that wrote nothing has none, nor one whose write was declined", async () => {
    const wrote = await make("write")
    await wrote.host.start("c")
    await wrote.host.send("c", "¶3을 옮겨 줘.")
    await settle()
    await wrote.host.send("c", "¶4도.")
    await settle()
    assert.deepEqual(await wrote.verdicts("c"), [{ checked: [3], rounds: [[]], versions: wrote.at(3) }, { checked: [4], rounds: [[]], versions: wrote.at(4) }], "each turn its own")
    assert.deepEqual(wrote.kept(), await wrote.verdicts("c"))
    for (const [name, answers] of [["talk", []], ["refuse", ["deny"]]] as [string, "deny"[]][]) {
      const none = await make(name, { answers: [...answers] })
      await none.host.start("c")
      await none.host.send("c", "하나")
      await settle()
      assert.deepEqual([await none.verdicts("c"), none.kept()], [[null], [null]], name)
      assert.equal(none.heard.filter((e) => e.type === "snapshot").length, 0, "and nothing more is said of it")
      await none.host.close()
    }
    await wrote.host.close()
  })

  test("a check that breaks is a verdict that says so, never a pass — and the turn ends as it would", async () => {
    const { host, kept, verdicts } = await make("write", { with: { listGlossary: () => { throw new Error("the glossary is broken") } } })
    await host.start("c")
    await host.send("c", "¶3을 옮겨 줘.")
    await settle()
    assert.deepEqual(await verdicts("c"), [{ checked: [3], rounds: [], error: "could not check: the glossary is broken" }])
    assert.deepEqual(kept(), await verdicts("c"))
    assert.equal((await host.open("c"))!.working, false)
    await host.close()
  })

  test("read back after the server starts again, the turns have their verdicts", async () => {
    const first = await make("check")
    await first.host.start("c")
    await first.host.send("c", "¶5를 옮겨서 넣어 줘.")
    await settle()
    const was = await first.verdicts("c")
    assert.ok(was[0])
    await first.host.close()
    const host = createAgentHost({ book: first.book, writer: first.writer, records: first.records, store: stubStore("check"), agentDir: join(dir, "agent"), openSession: stubSessions("check").open })
    assert.deepEqual((await host.open("c"))!.state.items.flatMap((i) => (i.type === "turn" ? [i.checks] : [])), was)
    await host.close()
  })

  // --- what no recording has: a session moved by hand, its turns' ends as recorded
  const byHand = async () => {
    const lib = await library()
    const sessions: { config: SessionConfig; end: (reason?: string) => Promise<void>; write: (id: number, text: string) => void; stop: () => string | null }[] = []
    let turns = 0
    const host = createAgentHost({
      ...lib, store: stubStore("talk"), agentDir: join(dir, "agent"),
      openSession: (config) => {
        const queue: SDKMessage[] = []
        let wake: (() => void) | null = null
        let closed = false
        const push = (m: unknown) => { queue.push(m as SDKMessage); wake?.() }
        push(recording("talk").find((m) => m.type === "system" && m.subtype === "init"))
        sessions.push({
          config,
          // a write as its tool makes it, then the same over the paragraph as it is
          write: (id, text) => void allowed({ ...lib, wrote: config.wrote }, "set_translation", { id, text, expectVersion: lib.book.getSegments([id])[0]!.version }, `toolu_${turns}_${Math.random()}`),
          stop: () => config.stop!(new AbortController().signal),
          end: async (reason = "completed") => {
            push({ ...recording("talk").find((m) => m.type === "result"), terminal_reason: reason, is_error: reason !== "completed", user_message_uuid: `u${++turns}`, total_cost_usd: 0 })
            await settle()
          },
        })
        return {
          messages: (async function* () {
            while (!closed || queue.length) {
              const next = queue.shift()
              if (next) yield next
              else await new Promise<void>((resolve) => { wake = resolve })
            }
          })(),
          send: () => "",
          interrupt: async () => undefined,
          close: async () => { closed = true; wake?.() },
        } as unknown as Session
      },
    })
    const start = async (convId: string) => {
      await host.start(convId)
      await host.send(convId, "하나")
      await settle()
      return sessions.at(-1)!
    }
    const verdicts = async (convId: string) => (await host.open(convId))!.state.items.flatMap((i) => (i.type === "turn" ? [i.checks] : []))
    return { ...lib, host, start, verdicts }
  }

  test("sent back at most three times; then what is left is the verdict", async () => {
    const { host, start, verdicts, at } = await byHand()
    const claude = await start("c")
    claude.write(5, "검사관이 왔다.")
    const said: boolean[] = []
    for (const again of ["조사관이 왔다.", "감독관이 왔다.", "심사관이 왔다."]) {
      const back = claude.stop()
      said.push(back !== null && back.includes("¶5") && back.includes("감찰관"))
      claude.write(5, again)
    }
    assert.deepEqual(said, [true, true, true])
    assert.equal(claude.stop(), null, "a fourth time it is let end")
    await claude.end()
    assert.deepEqual(await verdicts("c"), [{ checked: [5], rounds: [[missing], [missing], [missing], [missing]], versions: at(5) }])
    // and the next turn begins anew: what was wrong when it began is not its doing
    claude.write(5, "심사관이 또 왔다.")
    assert.equal(claude.stop(), null)
    await claude.end()
    assert.deepEqual((await verdicts("c")).at(-1), { checked: [5], rounds: [[]], versions: at(5) })
    await host.close()
  })

  test("what a paragraph was when the turn began is what counts, however often Claude wrote it", async () => {
    const { host, writer, start } = await byHand()
    writer.execute("updateSegment", { id: 5, targetDoc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "감찰관이 왔다." }] }] } })
    const claude = await start("c")
    claude.write(5, "검사관이 왔다.")
    claude.write(5, "검사관이 마침내 왔다.")
    assert.ok(claude.stop(), "the term was there before the turn, though not before the last write")
    await host.close()
  })

  test("a paragraph the translator changed after Claude wrote it is the translator's: not checked, not sent back", async () => {
    const { host, writer, start, verdicts, at } = await byHand()
    const mine = (id: number, text: string) => writer.execute("updateSegment", { id, targetDoc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] } })
    const claude = await start("c")
    claude.write(5, "검사관이 왔다.")
    claude.write(3, "마라가 장부를 맡았다.")
    mine(5, "조사원이 왔다.")
    assert.equal(claude.stop(), null)
    await claude.end()
    assert.deepEqual(await verdicts("c"), [{ checked: [3], rounds: [[]], versions: at(3) }], "only what is still Claude's")
    // sent back, and then the translator puts it right themselves: nothing of Claude's is left to judge
    mine(5, "감찰관이 왔다.")
    const again = await start("d")
    again.write(5, "검사관이 또 왔다.")
    assert.ok(again.stop())
    mine(5, "감찰관이 다시 왔다.")
    assert.equal(again.stop(), null)
    await again.end()
    assert.deepEqual(await verdicts("d"), [null])
    await host.close()
  })

  test("a turn that was stopped has no verdict; one that ended before it could be checked says so", async () => {
    const { host, writer, start, verdicts, kept } = await byHand()
    const claude = await start("c")
    claude.write(5, "검사관이 왔다.")
    await claude.end("aborted_streaming")
    claude.write(4, "장부는 틀렸다.")
    await claude.end("api_error")
    // sent back, and the turn failed before the fix was looked at: the first finding is not the verdict
    claude.write(3, "마라가 장부를 맡았다.")
    claude.write(5, "검사관이 다시 왔다.")
    assert.equal(claude.stop(), null, "wrong before the turn: not its doing")
    claude.write(3, "마라가 장부를 적었다.")
    await claude.end("api_error")
    const early = "the turn ended before it could be checked"
    assert.deepEqual(await verdicts("c"), [null, { checked: [4], rounds: [], error: early }, { checked: [3, 5], rounds: [[]], error: early }])
    assert.deepEqual(kept(), await verdicts("c"))
    // asked when the turn has been stopped already: nothing is judged, and nothing sent back
    writer.execute("updateSegment", { id: 5, targetDoc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "감찰관이 왔다." }] }] } })
    claude.write(5, "검사관이 왔다.")
    assert.equal(claude.config.stop!(AbortSignal.abort()), null)
    await claude.end("aborted_tools")
    assert.equal((await verdicts("c")).at(-1), null)
    // sent back, and the turn failed before Claude did anything: what was found is not the last word
    const sent = await start("d")
    writer.execute("updateSegment", { id: 5, targetDoc: null })
    sent.write(5, "검사관이 왔다.")
    assert.ok(sent.stop())
    await sent.end("api_error")
    assert.deepEqual(await verdicts("d"), [{ checked: [5], rounds: [[missing]], error: early }])
    await host.close()
  })

  test("two conversations at once: each is judged on its own writes", async () => {
    const { host, start, verdicts, at } = await byHand()
    const [a, b] = [await start("a"), await start("b")]
    a.write(5, "검사관이 왔다.")
    b.write(3, "마라가 장부를 맡았다.")
    assert.equal(b.stop(), null, "what is wrong with a's is not b's")
    assert.ok(a.stop())
    await b.end()
    a.write(5, "감찰관이 왔다.")
    assert.equal(a.stop(), null)
    await a.end()
    assert.deepEqual([await verdicts("a"), await verdicts("b")], [[{ checked: [5], rounds: [[missing], []], versions: at(5) }], [{ checked: [3], rounds: [[]], versions: at(3) }]])
    await host.close()
  })
})
