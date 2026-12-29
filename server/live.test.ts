// The live channel as a page meets it: a real WebSocket to the real HTTP server on 127.0.0.1.
import assert from "node:assert/strict"
import { createHash, randomUUID } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import type { Server } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, test } from "node:test"

import { WebSocket } from "ws"

import { applyMessage, foldAll, type Conversation } from "../shared/fold.ts"
import { ServerMessage, type Ask, type ClientMessage } from "../shared/live-protocol.ts"
import { PROTOCOL_VERSION } from "../shared/protocol.ts"
import { openBook, type BookReader } from "./book.ts"
import { openWriter, type Writer } from "./commands.ts"
import { COOKIE, createBookServer } from "./http.ts"
import { attachLive } from "./live.ts"
import { openAbout } from "./about.ts"
import { openAppearance } from "./appearance.ts"
import { createAgentHost, type AgentHost } from "./agent/host.ts"
import { describePlace } from "./agent/place.ts"
import { openRecords, type Records } from "./agent/records.ts"
import { fixtureBook } from "./agent/fixture-book.ts"
import { recording, stubSessions, stubStore } from "./agent/stub-session.ts"
import { openSettings } from "./settings.ts"
import { stubAccount } from "./agent/stub-session.ts"
import { PAGES, bookCopy } from "./testing.ts"

/** The preview of a write of a translation, as these tests expect it to be. */
const translationOf = (ask: Ask) => {
  assert.equal(ask.preview.kind, "translation")
  return ask.preview as Extract<Ask["preview"], { kind: "translation" }>
}
const TOKEN = "l".repeat(48)
const BOOT = "boot-live-test"

describe("the live channel", () => {
  let dir: string
  let book: BookReader
  let writer: Writer
  let server: Server
  let live: ReturnType<typeof attachLive>
  let records: Records
  let host: AgentHost
  let port: number
  const sockets: WebSocket[] = []

  /** A connection, and everything it has heard, in order. `next` resolves with the next message not yet taken. */
  const connect = (headers: Record<string, string> = { authorization: `Bearer ${TOKEN}` }, path = "/live") => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers })
    sockets.push(ws)
    const heard: ServerMessage[] = []
    let taken = 0
    const waiting: (() => void)[] = []
    ws.on("message", (data) => {
      heard.push(ServerMessage.parse(JSON.parse(String(data))))
      waiting.splice(0).forEach((wake) => wake())
    })
    const next = async (): Promise<ServerMessage> => {
      const deadline = Date.now() + 3000
      while (heard.length <= taken) {
        if (Date.now() > deadline) throw new Error("nothing was heard within 3 s")
        await new Promise<void>((wake) => { waiting.push(wake); setTimeout(wake, 100) })
      }
      return heard[taken++]!
    }
    /** How the handshake ended: "open", or the HTTP status it was refused with. */
    const opened = new Promise<"open" | number>((done) => {
      ws.once("open", () => done("open"))
      ws.once("unexpected-response", (_req, res) => done(res.statusCode ?? 0))
      ws.once("error", () => done(0))
    })
    return { ws, heard, next, opened }
  }

  const appearance = openAppearance(null)

  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "fitz-live-"))
    const { path } = await bookCopy(join(dir, "book"), "migrated")
    book = openBook(path)
    writer = openWriter(path)
    server = createBookServer({ book, writer, settings: openSettings(join(dir, "settings.json")), claude: stubAccount(), appearance, about: openAbout({ dbPath: dir, backupDir: dir, logFile: null, shell: null }), pagesDir: PAGES, token: TOKEN, clientDir: dir, bootId: BOOT })
    records = openRecords(path)
    // Claude Code is a recording here, played a message every 2 ms so that a turn takes a while
    host = createAgentHost({ book, writer, records, store: stubStore("talk"), agentDir: join(dir, "agent"), openSession: stubSessions("talk", { pace: 2 }).open })
    live = attachLive(server, { writer, host, appearance, token: TOKEN, bootId: BOOT })
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
    port = (server.address() as AddressInfo).port
  })
  after(async () => {
    for (const ws of sockets) ws.terminate()
    live?.close()
    await new Promise((done) => server?.close(done))
    await host?.close()
    records?.close()
    book?.close()
    writer?.close()
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  test("a connection is greeted with the protocol and the boot id", async () => {
    const { next, opened } = connect()
    assert.equal(await opened, "open")
    assert.deepEqual(await next(), { type: "hello", protocol: PROTOCOL_VERSION, bootId: BOOT })
  })

  test("only the app's own page gets in: its address, its origin, this launch's token", async () => {
    const here = `127.0.0.1:${port}`
    const refused = async (headers: Record<string, string>, path?: string) => await connect(headers, path).opened
    assert.equal(await refused({}), 401)
    assert.equal(await refused({ authorization: "Bearer wrong" }), 401)
    assert.equal(await refused({ cookie: `${COOKIE}=wrong` }), 401)
    assert.equal(await refused({ authorization: `Bearer ${TOKEN}`, origin: "http://evil.example" }), 403)
    assert.equal(await refused({ authorization: `Bearer ${TOKEN}`, host: `localhost:${port}` }), 403)
    assert.equal(await refused({ authorization: `Bearer ${TOKEN}` }, "/elsewhere"), 404)
    assert.equal(await refused({ authorization: `Bearer ${TOKEN}` }, "/live/more"), 404)
    // the page itself: its cookie, and the origin a browser always sends
    assert.equal(await refused({ cookie: `${COOKIE}=${TOKEN}`, origin: `http://${here}` }), "open")
  })

  test("every connection hears of a change once it is made, taken back and done again", async () => {
    const a = connect()
    const b = connect()
    await a.next()
    await b.next()
    const segment = book.listSegments(book.listChapters()[0]!.id)[0]!
    writer.execute("updateSegment", { id: segment.id, verified: !segment.verified, expectVersion: segment.version })
    const changed = await a.next()
    assert.equal(changed.type, "changed")
    assert.deepEqual(changed.type === "changed" && { name: changed.change.name, segmentIds: changed.change.segmentIds, kind: changed.change.kind, actor: changed.change.actor },
      { name: "updateSegment", segmentIds: [segment.id], kind: "do", actor: "translator" })
    assert.deepEqual(await b.next(), changed)
    writer.undo()
    const undone = await a.next()
    assert.equal(undone.type === "changed" && undone.change.kind, "undo")
    assert.deepEqual(await b.next(), undone)
    // one that has gone hears nothing, and does not stand in the way of the rest
    a.ws.terminate()
    writer.redo()
    const redone = await b.next()
    assert.equal(redone.type === "changed" && redone.change.kind, "redo")
    writer.undo()
    await b.next()
  })

  test("what a page sends that the channel does not take is answered with an error; the connection stays", async () => {
    const { ws, next } = connect()
    await next()
    ws.send("not json")
    assert.equal((await next()).type, "error")
    ws.send(JSON.stringify({ type: "dropEverything" }))
    assert.equal((await next()).type, "error")
    assert.equal(ws.readyState, WebSocket.OPEN)
  })

  const firstTurn = () => { const all = recording("talk"); return all.slice(0, all.findIndex((m) => m.type === "result") + 1) }
  const tell = (ws: WebSocket, message: ClientMessage) => ws.send(JSON.stringify(message))
  /** Fold what a page would: the conversation's snapshot, then each message for it after that. */
  const follow = (convId: string, heard: ServerMessage[]) => {
    let state: Conversation | null = null
    for (const m of heard) {
      if (m.type === "snapshot" && m.convId === convId) state = m.state
      else if (m.type === "message" && m.convId === convId && state) state = applyMessage(state, m.message)
    }
    return state
  }
  const until = async (done: () => boolean, what: string) => {
    for (let i = 0; i < 400 && !done(); i++) await new Promise((r) => setTimeout(r, 10))
    assert.ok(done(), what)
  }

  test("a conversation is begun, spoken in and followed over the channel", async () => {
    const page = connect()
    await page.next()
    tell(page.ws, { type: "start", convId: "conv-a" })
    const begun = await page.next()
    assert.deepEqual(begun.type === "snapshot" && { convId: begun.convId, items: begun.state.items, working: begun.working }, { convId: "conv-a", items: [], working: false })
    const uuid = randomUUID()
    tell(page.ws, { type: "send", uuid, convId: "conv-a", text: "첫 장을 읽어 줘." })
    await until(() => follow("conv-a", page.heard)?.items.at(-1)?.type === "turn", "the turn's end arrives")
    // the recorded turn, said back under the uuid the page sent it under
    const recorded = firstTurn().find((m) => m.type === "user" && typeof (m as { message: { content: unknown } }).message.content === "string")!.uuid!
    assert.deepEqual(follow("conv-a", page.heard), foldAll(JSON.parse(JSON.stringify(firstTurn()).replaceAll(recorded, uuid))))
    assert.deepEqual(follow("conv-a", page.heard), (await host.open("conv-a"))?.state, "the page ends where the server is")
  })

  test("where the translator is, sent with a message, goes to Claude beside it: recorded as it went", async () => {
    const chapter = book.listChapters()[0]!
    const [first] = book.listSegments(chapter.id)
    const place = { chapterId: chapter.id, onScreen: null, at: { segmentId: first!.id, side: "source" as const, words: null } }
    const page = connect()
    await page.next()
    tell(page.ws, { type: "start", convId: "conv-place" })
    tell(page.ws, { type: "send", uuid: randomUUID(), convId: "conv-place", text: "이거 무슨 뜻이야?", place })
    await until(() => follow("conv-place", page.heard)?.items.at(-1)?.type === "turn", "the turn's end arrives")
    // what went is recorded by its hash: the note describePlace makes of that place
    const sent = readFileSync(join(dir, "agent", "egress.jsonl"), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line)).filter((r) => r.convId === "conv-place")
    const note = describePlace(book, place)!
    assert.deepEqual(sent.filter((r) => r.kind !== "tool").map((r) => [r.kind, r.sha256]), [
      ["message", createHash("sha256").update("이거 무슨 뜻이야?").digest("hex")],
      ["context", createHash("sha256").update(note).digest("hex")],
    ])
    // a place that is not one is not taken, and nothing of the message goes
    page.ws.send(JSON.stringify({ type: "send", uuid: randomUUID(), convId: "conv-place", text: "여기는?", place: { ...place, at: { ...place.at, side: "page" } } }))
    await until(() => page.heard.some((m) => m.type === "error"), "it is refused")
    assert.equal(readFileSync(join(dir, "agent", "egress.jsonl"), "utf8").split("\n").filter((line) => line.includes("conv-place") && line.includes('"message"')).length, 1)
  })

  test("a page that opens the conversation in the middle of a turn ends where the server is", async () => {
    const first = connect()
    await first.next()
    tell(first.ws, { type: "start", convId: "conv-b" })
    tell(first.ws, { type: "send", uuid: randomUUID(), convId: "conv-b", text: "첫 장을 읽어 줘." })
    await until(() => first.heard.filter((m) => m.type === "message").length > 40, "the turn is under way")
    const late = connect()
    await late.next()
    tell(late.ws, { type: "open", convId: "conv-b" })
    await until(() => follow("conv-b", late.heard)?.items.at(-1)?.type === "turn", "the turn's end arrives at the late page")
    const snapshot = late.heard.find((m) => m.type === "snapshot")
    assert.ok(snapshot?.type === "snapshot" && snapshot.working && snapshot.state.items.length > 0, "it was given the conversation as it stood, mid-turn")
    assert.deepEqual(follow("conv-b", late.heard), (await host.open("conv-b"))?.state)
    assert.deepEqual(follow("conv-b", late.heard), follow("conv-b", first.heard))
  })

  test("the conversations there are can be asked for", async () => {
    const page = connect()
    await page.next()
    tell(page.ws, { type: "list" })
    const listed = await page.next()
    assert.ok(listed.type === "conversations")
    const mine = listed.conversations.filter((c) => c.id === "conv-a" || c.id === "conv-b")
    assert.deepEqual(mine.map((c) => c.title).sort(), ["첫 장을 읽어 줘.", "첫 장을 읽어 줘."])
    assert.deepEqual(listed.conversations, host.list())
  })

  test("how much is used can be asked for: the answer is the host's", async () => {
    const page = connect()
    await page.next()
    tell(page.ws, { type: "usage", convId: "conv-a" })
    await until(() => page.heard.some((m) => m.type === "usage"), "the answer arrives")
    assert.deepEqual(page.heard.find((m) => m.type === "usage"), { type: "usage", convId: "conv-a", ...(await host.usage("conv-a")) })
  })

  test("the models offered can be asked for, and a model and effort chosen is said to every page", async () => {
    const page = connect()
    const other = connect()
    await page.next()
    await other.next()
    tell(page.ws, { type: "models", convId: "conv-a" })
    await until(() => page.heard.some((m) => m.type === "models"), "the models arrive")
    assert.deepEqual(page.heard.find((m) => m.type === "models"), { type: "models", convId: "conv-a", models: await host.models("conv-a") })
    // asked for no conversation (the settings): answered for none
    tell(page.ws, { type: "models" })
    await until(() => page.heard.filter((m) => m.type === "models").length === 2, "the models arrive again")
    assert.deepEqual(page.heard.filter((m) => m.type === "models")[1], { type: "models", models: await host.models() })
    tell(page.ws, { type: "choose", convId: "conv-a", choice: { model: "claude-haiku-5-5", effort: "low" } })
    const chosen = (m: { type: string }) => m.type === "snapshot" && (m as { choice?: { model: string } }).choice?.model === "claude-haiku-5-5"
    await until(() => page.heard.some(chosen) && other.heard.some(chosen), "every page hears the choice")
    assert.deepEqual((await host.open("conv-a"))?.choice, { model: "claude-haiku-5-5", effort: "low" })
  })

  test("stop reaches Claude Code; a conversation that is not there, or words that are not a message, get an error", async () => {
    const page = connect()
    await page.next()
    tell(page.ws, { type: "open", convId: "nobody" })
    const none = await page.next()
    assert.deepEqual(none.type === "error" && none.convId, "nobody")
    tell(page.ws, { type: "send", uuid: randomUUID(), convId: "nobody", text: "여보세요" })
    assert.equal((await page.next()).type, "error")
    page.ws.send(JSON.stringify({ type: "send", uuid: randomUUID(), convId: "conv-a", text: "" }))
    assert.equal((await page.next()).type, "error")
    page.ws.send(JSON.stringify({ type: "send", uuid: randomUUID(), convId: "conv-a", text: "x".repeat(20_001) }))
    assert.equal((await page.next()).type, "error")
    tell(page.ws, { type: "stop", convId: "conv-a" })
    tell(page.ws, { type: "stop", convId: "nobody" })
    await new Promise((r) => setTimeout(r, 50))
    assert.equal(page.ws.readyState, WebSocket.OPEN)
  })

  test("closing the channel ends its connections", async () => {
    const { ws, next } = connect()
    await next()
    const closed = new Promise((done) => ws.once("close", done))
    live.close()
    await closed
    assert.equal(ws.readyState, WebSocket.CLOSED)
  })
})

describe("a write Claude asks to make, over the live channel", () => {
  let dir: string
  let book: BookReader
  let writer: Writer
  let server: Server
  let live: ReturnType<typeof attachLive>
  let records: Records
  let host: AgentHost
  let port: number
  const sockets: WebSocket[] = []

  const appearance = openAppearance(null)

  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "fitz-live-write-"))
    // the book the recording was made on
    const path = await fixtureBook(join(dir, "book.db"))
    book = openBook(path)
    writer = openWriter(path)
    server = createBookServer({ book, writer, settings: openSettings(join(dir, "settings.json")), claude: stubAccount(), appearance, about: openAbout({ dbPath: dir, backupDir: dir, logFile: null, shell: null }), pagesDir: dir, token: TOKEN, clientDir: dir, bootId: BOOT })
    records = openRecords(path)
    host = createAgentHost({ book, writer, records, store: stubStore("write"), agentDir: join(dir, "agent"), openSession: stubSessions("write", { pace: 1 }).open })
    live = attachLive(server, { writer, host, appearance, token: TOKEN, bootId: BOOT })
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
    port = (server.address() as AddressInfo).port
  })
  after(async () => {
    for (const ws of sockets) ws.terminate()
    live?.close()
    await new Promise((done) => server?.close(done))
    await host?.close()
    records?.close()
    book?.close()
    writer?.close()
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  /** A page: what it has heard, and a way to say something once it is connected. */
  const page = async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${port}/live`, { headers: { authorization: `Bearer ${TOKEN}` } })
    sockets.push(ws)
    const heard: ServerMessage[] = []
    ws.on("message", (data) => heard.push(ServerMessage.parse(JSON.parse(String(data)))))
    await new Promise((done) => ws.once("open", done))
    return { heard, tell: (message: unknown) => ws.send(JSON.stringify(message)) }
  }
  const until = async (done: () => boolean, what: string) => {
    for (let i = 0; i < 400 && !done(); i++) await new Promise((r) => setTimeout(r, 10))
    assert.ok(done(), what)
  }

  test("the write is put to every page with what it would do; a page's answer makes it, and the book's change is said", async () => {
    const first = await page()
    first.tell({ type: "start", convId: "conv-w" } satisfies ClientMessage)
    first.tell({ type: "send", uuid: randomUUID(), convId: "conv-w", text: "¶3을 옮겨서 넣어 줘." } satisfies ClientMessage)
    await until(() => first.heard.some((m) => m.type === "ask"), "the write is asked about")
    const asked = first.heard.find((m) => m.type === "ask")
    assert.ok(asked?.type === "ask" && asked.convId === "conv-w")
    const { ask } = asked
    assert.deepEqual({ tool: ask.tool, segmentId: translationOf(ask).segmentId, before: translationOf(ask).before }, { tool: "set_translation", segmentId: 3, before: "" })
    assert.equal(book.getSegments([3])[0]!.targetDoc, null, "nothing is written while it waits")
    // a page that opens the conversation now is given the question too
    const late = await page()
    late.tell({ type: "open", convId: "conv-w" } satisfies ClientMessage)
    await until(() => late.heard.some((m) => m.type === "snapshot"), "the late page has the conversation")
    const snapshot = late.heard.find((m) => m.type === "snapshot")
    assert.deepEqual(snapshot?.type === "snapshot" && snapshot.asks, [ask])

    // what is not an answer is not taken, and answers nothing
    first.tell({ type: "answer", convId: "conv-w", toolUseId: ask.toolUseId, decision: "cancelled" })
    first.tell({ type: "answer", convId: "conv-w", toolUseId: "toolu_nobody", decision: "allow" } satisfies ClientMessage)
    await until(() => first.heard.filter((m) => m.type === "error").length === 2, "both are refused")
    assert.equal(book.getSegments([3])[0]!.targetDoc, null)

    late.tell({ type: "answer", convId: "conv-w", toolUseId: ask.toolUseId, decision: "allow" } satisfies ClientMessage)
    const said = () => first.heard.flatMap((m) => (m.type === "changed" ? [{ name: m.change.name, segmentIds: m.change.segmentIds, kind: m.change.kind, actor: m.change.actor }] : []))
    await until(() => said().some((c) => c.name === "acceptProposal"), "the book's change is said")
    assert.deepEqual(first.heard.filter((m) => m.type === "asked"), [{ type: "asked", convId: "conv-w", toolUseId: ask.toolUseId, decision: "allow" }])
    // proposed as it was asked about, Claude's; taken as it was allowed, the translator's
    assert.deepEqual(said(), [{ name: "propose", segmentIds: [3], kind: "do", actor: "agent" }, { name: "acceptProposal", segmentIds: [3], kind: "do", actor: "translator" }])
    assert.equal(book.getSegments([3])[0]!.targetText, translationOf(ask).after)
    await until(() => first.heard.some((m) => m.type === "message" && (m.message as { type?: string }).type === "result"), "the turn ends")
    assert.deepEqual((await host.open("conv-w"))?.asks, [])
    // answered once: a second answer finds nothing waiting
    first.tell({ type: "answer", convId: "conv-w", toolUseId: ask.toolUseId, decision: "deny" } satisfies ClientMessage)
    await until(() => first.heard.filter((m) => m.type === "error").length === 3, "the late answer is refused")
    assert.equal(book.getSegments([3])[0]!.targetText, translationOf(ask).after)
  })
})
