// The conversations' host, on sessions that replay recordings: no Claude Code is started.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { foldAll } from "../../shared/fold.ts"
import { openBook, type BookReader } from "../book.ts"
import { fixtureBook } from "./fixture-book.ts"
import { createAgentHost, type HostEvent } from "./host.ts"
import { openRecords, type Records } from "./records.ts"
import { DEFAULTS } from "./session.ts"
import { recording, stubSessions } from "./stub-session.ts"

const settle = () => new Promise((resolve) => setTimeout(resolve, 20))

describe("the host of the conversations", () => {
  let dir: string
  let path: string
  let book: BookReader
  let records: Records
  let sql: DatabaseSync
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "fitz-host-"))
    path = await fixtureBook(join(dir, "book.db"))
    book = openBook(path)
    records = openRecords(path)
    sql = new DatabaseSync(path, { readOnly: true })
  })
  after(() => {
    book?.close()
    records?.close()
    sql?.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const make = (name = "talk") => {
    const sessions = stubSessions(name)
    const host = createAgentHost({ book, records, agentDir: join(dir, "agent"), openSession: sessions.open })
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
