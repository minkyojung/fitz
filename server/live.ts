// The live channel: one WebSocket per page at /live, for what the server has to say unasked — for now, that the book
// changed. It is let in as an HTTP request is: this server's address, its own page's origin, this launch's token.
import type { IncomingMessage, Server } from "node:http"
import type { Duplex } from "node:stream"

import { WebSocket, WebSocketServer } from "ws"

import type { ServerMessage } from "../shared/live-protocol.ts"
import { PROTOCOL_VERSION } from "../shared/protocol.ts"
import type { Writer } from "./commands.ts"
import { holdsToken, strangerTo } from "./http.ts"

/** More than any message here needs; a larger one ends the connection. */
const MAX_MESSAGE = 256 * 1024
/** A connection that does not answer a ping within this is gone, and is dropped. */
const BEAT_MS = 30_000

export function attachLive(server: Server, o: { writer: Writer; token: string; bootId: string }) {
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
    // nothing is taken from the page on this channel yet (the conversation with Claude will be)
    ws.on("message", () => say(ws, { type: "error", message: "this channel takes no messages yet" }))
    say(ws, { type: "hello", protocol: PROTOCOL_VERSION, bootId: o.bootId })
  })

  const unwatch = o.writer.watch((change) => {
    for (const ws of sockets.clients) say(ws, { type: "changed", change })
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
      clearInterval(beat)
      for (const ws of sockets.clients) ws.terminate()
      sockets.close()
    },
  }
}
