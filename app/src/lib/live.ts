import { ServerMessage } from "@shared/live-protocol.ts"

/** How long to wait before connecting again, each time longer; the last holds. */
const RETRY_MS = [500, 1000, 2000, 5000]

/** The live channel to the server: one WebSocket, made again whenever it drops. `onOpen` is told whether this is a
 *  connection after a drop — the page may have missed something meanwhile. Returns what closes it for good. */
export function connectLive({ onMessage, onOpen }: { onMessage: (message: ServerMessage) => void; onOpen: (again: boolean) => void }): () => void {
  let socket: WebSocket | null = null
  let closed = false
  let attempts = 0
  let opened = 0
  let timer: number | undefined

  const connect = () => {
    // same origin: the cookie the server set goes with the handshake
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/live`)
    socket = ws
    ws.onopen = () => {
      attempts = 0
      onOpen(opened++ > 0)
    }
    ws.onmessage = (event) => {
      let parsed
      try {
        parsed = ServerMessage.safeParse(JSON.parse(String(event.data)))
      } catch {
        parsed = null
      }
      // a message this page does not know is a server of another protocol: said, never guessed at
      if (!parsed?.success) return console.error("the live channel said something this page does not understand")
      onMessage(parsed.data)
    }
    ws.onclose = () => {
      if (closed) return
      timer = window.setTimeout(connect, RETRY_MS[Math.min(attempts++, RETRY_MS.length - 1)])
    }
  }
  connect()

  return () => {
    closed = true
    window.clearTimeout(timer)
    socket?.close()
  }
}
