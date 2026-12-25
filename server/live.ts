// The live channel: one WebSocket per page at /live. It carries what the server has to say unasked — that the book
// changed, and the conversations with Claude as they go — and what the page says to Claude. It is let in as an HTTP
// request is: this server's address, its own page's origin, this launch's token. Every message from the page is
// checked against the protocol; what does not fit is answered with an error and changes nothing.
import type { IncomingMessage, Server } from "node:http"
import type { Duplex } from "node:stream"

import { WebSocket, WebSocketServer } from "ws"

import { ClientMessage, type ServerMessage } from "../shared/live-protocol.ts"
import { PROTOCOL_VERSION } from "../shared/protocol.ts"
import type { AgentHost } from "./agent/host.ts"
import type { Appearance } from "./appearance.ts"
import type { Writer } from "./commands.ts"
import { holdsToken, strangerTo } from "./http.ts"

/** More than any message here needs; a larger one ends the connection. */
const MAX_MESSAGE = 256 * 1024
/** A connection that does not answer a ping within this is gone, and is dropped. */
const BEAT_MS = 30_000

export function attachLive(server: Server, o: { writer: Writer; host: AgentHost; appearance: Appearance; token: string; bootId: string }) {
  const sockets = new WebSocketServer({ noServer: true, maxPayload: MAX_MESSAGE })
  const say = (ws: WebSocket, message: ServerMessage) => {
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(message))
  }
  const refuse = (socket: Duplex, status: number, why: string) => {
    socket.end(`HTTP/1.1 ${status} ${why}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`)
  }

  server.on("upgrade", (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    const stranger = strangerTo(req)
    if (stranger) return refuse(socket, 403, "Forbidden")
    if (req.url !== "/live") return refuse(socket, 404, "Not Found")
    if (!holdsToken(req, o.token)) return refuse(socket, 401, "Unauthorized")
    sockets.handleUpgrade(req, socket, head, (ws) => sockets.emit("connection", ws))
  })

  const answered = new WeakSet<WebSocket>()
  sockets.on("connection", (ws: WebSocket) => {
    answered.add(ws)
    ws.on("pong", () => answered.add(ws))
    ws.on("error", (e) => console.error("a live connection failed:", e.message))
    ws.on("message", (data) => {
      let parsed
      try {
        parsed = ClientMessage.safeParse(JSON.parse(String(data)))
      } catch {
        parsed = null
      }
      if (!parsed?.success) return say(ws, { type: "error", message: "that is not a message this channel takes" })
      const said = parsed.data
      const act = async () => {
        if (said.type === "list") return say(ws, { type: "conversations", conversations: o.host.list() })
        if (said.type === "usage") return say(ws, { type: "usage", convId: said.convId, ...(await o.host.usage(said.convId)) })
        if (said.type === "models") return say(ws, { type: "models", ...(said.convId !== undefined && { convId: said.convId }), models: await o.host.models(said.convId) })
        if (said.type === "choose") return o.host.choose(said.convId, said.choice)
        if (said.type === "mode") return o.host.mode(said.convId, said.mode)
        if (said.type === "start") return say(ws, { type: "snapshot", ...(await o.host.start(said.convId)) })
        if (said.type === "open") {
          const snapshot = await o.host.open(said.convId)
          return say(ws, snapshot ? { type: "snapshot", ...snapshot } : { type: "error", convId: said.convId, message: `no conversation ${said.convId}` })
        }
        if (said.type === "send") return o.host.send(said.convId, said.text, said.place ?? null, said.uuid)
        if (said.type === "answer") {
          if (!o.host.answer(said.convId, said.toolUseId, said.decision)) say(ws, { type: "error", convId: said.convId, message: "that question is no longer open" })
          return
        }
        if (said.type === "stop") return o.host.stop(said.convId)
      }
      act().catch((e: unknown) => say(ws, { type: "error", ...("convId" in said ? { convId: said.convId } : {}), message: e instanceof Error ? e.message : String(e) }))
    })
    say(ws, { type: "hello", protocol: PROTOCOL_VERSION, bootId: o.bootId })
  })

  const unwatch = o.writer.watch((change) => {
    for (const ws of sockets.clients) say(ws, { type: "changed", change })
  })
  // one person, one book: every window hears every conversation, and folds the ones it shows
  const unhear = o.host.watch((event) => {
    for (const ws of sockets.clients) say(ws, event)
  })
  // the window's theme, as the shell changed it: every window shows the settings as they are
  const unsee = o.appearance.watch((theme) => {
    for (const ws of sockets.clients) say(ws, { type: "theme", theme })
  })
  const beat = setInterval(() => {
    for (const ws of sockets.clients) {
      if (!answered.has(ws)) {
        ws.terminate()
        continue
      }
      answered.delete(ws)
      ws.ping()
    }
  }, BEAT_MS)
  beat.unref()

  return {
    /** End every connection and say no more. */
    close(): void {
      unwatch()
      unhear()
      unsee()
      clearInterval(beat)
      for (const ws of sockets.clients) ws.terminate()
      sockets.close()
    },
  }
}
