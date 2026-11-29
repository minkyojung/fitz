import { useEffect, useState } from "react"

import { applyMessage, type Conversation } from "@shared/fold.ts"
import type { Ask } from "@shared/live-protocol.ts"

import { live } from "@/lib/live"

const KEY = "fitz:conversation"
/** This window's conversation: an id the page makes, kept for the window's life so that loading the page again opens
 *  the same one. Another window is another conversation. */
function conversationId(): string {
  const kept = sessionStorage.getItem(KEY)
  if (kept) return kept
  const made = crypto.randomUUID()
  sessionStorage.setItem(KEY, made)
  return made
}

/** The conversation with Claude, followed over the live channel: the server's snapshot, then each message folded onto
 *  it as the server folds it. Whenever the channel opens — the first time, or again after a drop — the conversation is
 *  asked for anew, so what was missed is in the snapshot. */
export function useClaude() {
  const [convId] = useState(conversationId)
  const [conversation, setConversation] = useState<Conversation | null>(null)
  // the writes Claude is waiting to be allowed
  const [asks, setAsks] = useState<Ask[]>([])
  const [error, setError] = useState<string | null>(null)
  // said, and not yet heard back from the server
  const [pending, setPending] = useState(false)

  useEffect(
    () =>
      live().listen({
        onOpen: () => live().send({ type: "start", convId }),
        onMessage: (message) => {
          if (message.type === "snapshot" && message.convId === convId) {
            setConversation(message.state)
            setAsks(message.asks)
            setPending(false)
          } else if (message.type === "message" && message.convId === convId) {
            // before the snapshot there is nothing to fold onto: the snapshot will hold what these said
            setConversation((state) => (state ? applyMessage(state, message.message) : state))
            setPending(false)
          } else if (message.type === "ask" && message.convId === convId) {
            setAsks((asks) => [...asks.filter((ask) => ask.toolUseId !== message.ask.toolUseId), message.ask])
          } else if (message.type === "asked" && message.convId === convId) {
            setAsks((asks) => asks.filter((ask) => ask.toolUseId !== message.toolUseId))
          } else if (message.type === "error" && message.convId === convId) {
            setError(message.message)
            setPending(false)
          }
        },
      }),
    [convId],
  )

  return {
    conversation,
    asks,
    error,
    working: pending || conversation?.status === "running",
    send(text: string) {
      setError(null)
      setPending(true)
      live().send({ type: "send", convId, text })
    },
    stop() {
      live().send({ type: "stop", convId })
    },
    /** Answer a write Claude asked to make. The question goes when the server says it is answered. */
    answer(toolUseId: string, decision: "allow" | "always" | "deny") {
      live().send({ type: "answer", convId, toolUseId, decision })
    },
  }
}
