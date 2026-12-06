import { useEffect, useState } from "react"

import { applyMessage, type Conversation } from "@shared/fold.ts"
import type { Ask, Choice, Place, ServerMessage } from "@shared/live-protocol.ts"

import { live } from "@/lib/live"

const KEY = "fitz:conversation"
/** This window's conversation: an id the page makes, kept for the window's life so that loading the page again opens
 *  the same one. Another window is another conversation. */
function windowConversation(): string {
  return sessionStorage.getItem(KEY) ?? chooseConversation(crypto.randomUUID())
}
/** Make another conversation this window's: one from the list, or a new id for a new one. */
function chooseConversation(convId: string): string {
  sessionStorage.setItem(KEY, convId)
  return convId
}

/** What of the conversation is the window's, not the server's: which one it is, and what is being written to it. Held
 *  above wherever the conversation is shown, so that it is the same wherever that is; what was said in it is the
 *  server's, asked for where it is shown (useClaude). */
export type Chat = {
  convId: string
  /** Open this conversation: one from the list, or a new id for a new one. What was being written is let go. */
  open: (convId: string) => void
  draft: string
  setDraft: (draft: string) => void
}

export function useChat(): Chat {
  const [convId, setConvId] = useState(windowConversation)
  const [draft, setDraft] = useState("")
  const open = (next: string) => {
    setConvId(chooseConversation(next))
    setDraft("")
  }
  return { convId, open, draft, setDraft }
}

/** One of the conversations there are. */
export type Listed = Extract<ServerMessage, { type: "conversations" }>["conversations"][number]

/** The conversations something was said in, asked for whenever `wanted` becomes true (the list is opened). null
 *  until the server has answered. */
export function useConversations(wanted: boolean): Listed[] | null {
  const [listed, setListed] = useState<Listed[] | null>(null)
  useEffect(() => {
    if (!wanted) return
    const stop = live().listen({
      onOpen: () => live().send({ type: "list" }),
      onMessage: (message) => {
        if (message.type === "conversations") setListed(message.conversations)
      },
    })
    return () => {
      stop()
      setListed(null)
    }
  }, [wanted])
  return listed
}

/** The conversation with Claude, followed over the live channel: the server's snapshot, then each message folded onto
 *  it as the server folds it. Whenever the channel opens — the first time, or again after a drop — the conversation is
 *  asked for anew, so what was missed is in the snapshot. */
export function useClaude(convId: string) {
  const [conversation, setConversation] = useState<Conversation | null>(null)
  // the writes Claude is waiting to be allowed
  const [asks, setAsks] = useState<Ask[]>([])
  const [error, setError] = useState<string | null>(null)
  // said, and not yet heard back from the server
  const [pending, setPending] = useState(false)
  // the model and effort chosen for it, as the server says: null until the first snapshot
  const [choice, setChoice] = useState<Choice | null>(null)
  // its name, as the server says: null until something is said in it
  const [title, setTitle] = useState<string | null>(null)

  useEffect(
    () =>
      live().listen({
        onOpen: () => live().send({ type: "start", convId }),
        onMessage: (message) => {
          if (message.type === "snapshot" && message.convId === convId) {
            setConversation(message.state)
            setAsks(message.asks)
            setChoice(message.choice)
            setTitle(message.title)
            setPending(false)
          } else if (message.type === "message" && message.convId === convId) {
            // before the snapshot there is nothing to fold onto: the snapshot will hold what these said
            setConversation((state) => (state ? applyMessage(state, message.message) : state))
            setPending(false)
          } else if (message.type === "titled" && message.convId === convId) {
            setTitle(message.title)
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
    /** Say something to Claude, with where in the book the translator is, if they are somewhere. */
    send(text: string, place: Place | null) {
      setError(null)
      setPending(true)
      // the message's own uuid: Claude Code says it back under it
      live().send({ type: "send", convId, text, place, uuid: crypto.randomUUID() })
    },
    stop() {
      live().send({ type: "stop", convId })
    },
    choice,
    title,
    /** Run its Claude at this model and effort from now on. What is shown is what the server says back (it may bring
     *  an effort the model cannot run at to the nearest it can), so nothing is changed here until it does. */
    choose(next: Choice) {
      live().send({ type: "choose", convId, choice: next })
    },
    /** Answer a write Claude asked to make. The question goes when the server says it is answered. */
    answer(toolUseId: string, decision: "allow" | "always" | "deny") {
      live().send({ type: "answer", convId, toolUseId, decision })
    },
  }
}
