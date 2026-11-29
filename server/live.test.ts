// The live channel as a page meets it: a real WebSocket to the real HTTP server on 127.0.0.1.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import type { Server } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, test } from "node:test"

import { WebSocket } from "ws"

import { applyMessage, foldAll, type Conversation } from "../shared/fold.ts"
import { ServerMessage, type ClientMessage } from "../shared/live-protocol.ts"
import { PROTOCOL_VERSION } from "../shared/protocol.ts"
import { openBook, type BookReader } from "./book.ts"
import { openWriter, type Writer } from "./commands.ts"
import { COOKIE, createBookServer } from "./http.ts"
import { attachLive } from "./live.ts"
import { createAgentHost, type AgentHost } from "./agent/host.ts"
import { openRecords, type Records } from "./agent/records.ts"
import { recording, stubSessions } from "./agent/stub-session.ts"
import { PAGES, bookCopy } from "./testing.ts"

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

  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "fitz-live-"))
    const { path } = await bookCopy(join(dir, "book"), "migrated")
    book = openBook(path)
    writer = openWriter(path)
    server = createBookServer({ book, writer, pagesDir: PAGES, token: TOKEN, clientDir: dir, bootId: BOOT })
    records = openRecords(path)
    // Claude Code is a recording here, played a message every 2 ms so that a turn takes a while
    host = createAgentHost({ book, records, agentDir: join(dir, "agent"), openSession: stubSessions("talk", { pace: 2 }).open })
    live = attachLive(server, { writer, host, token: TOKEN, bootId: BOOT })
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
    tell(page.ws, { type: "send", convId: "conv-a", text: "첫 장을 읽어 줘." })
    await until(() => follow("conv-a", page.heard)?.items.at(-1)?.type === "turn", "the turn's end arrives")
    assert.deepEqual(follow("conv-a", page.heard), foldAll(firstTurn()))
    assert.deepEqual(follow("conv-a", page.heard), host.open("conv-a")?.state, "the page ends where the server is")
  })

  test("a page that opens the conversation in the middle of a turn ends where the server is", async () => {
    const first = connect()
    await first.next()
    tell(first.ws, { type: "start", convId: "conv-b" })
    tell(first.ws, { type: "send", convId: "conv-b", text: "첫 장을 읽어 줘." })
    await until(() => first.heard.filter((m) => m.type === "message").length > 40, "the turn is under way")
    const late = connect()
    await late.next()
    tell(late.ws, { type: "open", convId: "conv-b" })
    await until(() => follow("conv-b", late.heard)?.items.at(-1)?.type === "turn", "the turn's end arrives at the late page")
    const snapshot = late.heard.find((m) => m.type === "snapshot")
    assert.ok(snapshot?.type === "snapshot" && snapshot.working && snapshot.state.items.length > 0, "it was given the conversation as it stood, mid-turn")
    assert.deepEqual(follow("conv-b", late.heard), host.open("conv-b")?.state)
    assert.deepEqual(follow("conv-b", late.heard), follow("conv-b", first.heard))
  })

  test("stop reaches Claude Code; a conversation that is not there, or words that are not a message, get an error", async () => {
    const page = connect()
    await page.next()
    tell(page.ws, { type: "open", convId: "nobody" })
    const none = await page.next()
    assert.deepEqual(none.type === "error" && none.convId, "nobody")
    tell(page.ws, { type: "send", convId: "nobody", text: "여보세요" })
    assert.equal((await page.next()).type, "error")
    page.ws.send(JSON.stringify({ type: "send", convId: "conv-a", text: "" }))
    assert.equal((await page.next()).type, "error")
    page.ws.send(JSON.stringify({ type: "send", convId: "conv-a", text: "x".repeat(20_001) }))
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
