import { ServerMessage, type ClientMessage } from "@shared/live-protocol.ts"

/** How long to wait before connecting again, each time longer; the last holds. */
const RETRY_MS = [500, 1000, 2000, 5000]

export interface LiveListener {
  onMessage: (message: ServerMessage) => void
  /** The channel is open. `again`: it had been open before and dropped — something may have been missed meanwhile. */
  onOpen: (again: boolean) => void
}

/** The live channel to the server: one WebSocket for the page, made again whenever it drops. What is sent while it is
 *  down goes once it is up. */
function openLive() {
  const listeners = new Set<LiveListener>()
  const waiting: ClientMessage[] = []
  let socket: WebSocket | null = null
  let attempts = 0
  let opened = 0

  const connect = () => {
    // same origin: the cookie the server set goes with the handshake
    const ws = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/live`)
    socket = ws
    ws.onopen = () => {
      attempts = 0
      const again = opened++ > 0
      for (const listener of listeners) listener.onOpen(again)
      for (const message of waiting.splice(0)) ws.send(JSON.stringify(message))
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
      for (const listener of listeners) listener.onMessage(parsed.data)
    }
    ws.onclose = () => {
      window.setTimeout(connect, RETRY_MS[Math.min(attempts++, RETRY_MS.length - 1)])
    }
  }
  connect()

  return {
    send(message: ClientMessage) {
      if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message))
      else waiting.push(message)
    },
    /** Hear the channel from now on; told at once if it is already open. Returns what stops the hearing. */
    listen(listener: LiveListener): () => void {
      listeners.add(listener)
      if (socket?.readyState === WebSocket.OPEN) queueMicrotask(() => listeners.has(listener) && listener.onOpen(false))
      return () => listeners.delete(listener)
    },
  }
}

let channel: ReturnType<typeof openLive> | null = null
/** The page's one live channel, opened when first asked for and kept for as long as the page is. */
export const live = () => (channel ??= openLive())
