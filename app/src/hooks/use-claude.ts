import { useCallback, useEffect, useRef, useState } from "react"

import { applyMessage, type Conversation } from "@shared/fold.ts"
import type { Ask, Choice, Place, ServerMessage } from "@shared/live-protocol.ts"
import { CLAUDE_DRAFT_MAX, type Settings } from "@shared/protocol.ts"

import type { Keep } from "@/hooks/use-kept"

import { live } from "@/lib/live"
import { afterMessage, afterSnapshot, type Sending } from "@/lib/sending"

/** How long the place to write is still before what is in it is kept: a word is many keys. */
const TYPED_MS = 300

/** What is being written to a conversation, as it is kept: nothing, when nothing but spaces is. */
export const keptDraft = (convId: string, draft: string): Settings["claudeDraft"] => (draft.trim() ? { convId, text: draft.slice(0, CLAUDE_DRAFT_MAX) } : null)

/** What of the conversation is the window's, not the server's: which one it is, and what is being written to it. Held
 *  above wherever the conversation is shown, so that it is the same wherever that is; what was said in it is the
 *  server's, asked for where it is shown (useClaude). */
export type Chat = {
  convId: string
  /** Open this conversation: one from the list, or a new id for a new one. What was being written is let go. */
  open: (convId: string) => void
  draft: string
  setDraft: (draft: string) => void
  /** Whether the server is known to have it: it has been shown, and the server gave it. Only then is it looked at
   *  where it is not shown (useClaude's `create: false`): of one it does not have, the server says so as an error of
   *  that conversation, which a view of it opening meanwhile would show. The one kept is known: it is kept once given,
   *  and the server keeps a record of each it gave from then on. */
  known: boolean
  /** The server gave this conversation where it is shown. */
  know: (convId: string) => void
}

/** The window's conversation, as it was left (docs/view-state.md): the one used last, and what was being written to it.
 *  Which one is kept once the server gives it; what is written, once the keys are still, and its going at once — sent
 *  or let go, it must not come back with a reload. What waits for the keys to be still is kept as the page goes (App). */
export function useChat(kept: Pick<Settings, "conversationId" | "claudeDraft">, keep: Keep): Chat {
  const [convId, setConvId] = useState(() => kept.conversationId ?? crypto.randomUUID())
  const [draft, setDraftNow] = useState(kept.claudeDraft !== null && kept.claudeDraft.convId === kept.conversationId ? kept.claudeDraft.text : "")
  const [knownId, setKnownId] = useState(kept.conversationId)
  const typing = useRef(0)
  const setDraft = useCallback((next: string) => {
    setDraftNow(next)
    clearTimeout(typing.current)
    const value = keptDraft(convId, next)
    if (value === null) keep({ claudeDraft: null })
    else typing.current = window.setTimeout(() => keep({ claudeDraft: value }), TYPED_MS)
  }, [convId, keep])
  useEffect(() => () => clearTimeout(typing.current), [])
  const open = (next: string) => {
    setConvId(next)
    setDraft("")
  }
  // the same function from one drawing to the next: what it is given to calls it from an effect
  const know = useCallback((id: string) => {
    setKnownId(id)
    keep({ conversationId: id })
  }, [keep])
  return { convId, open, draft, setDraft, known: knownId === convId, know }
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
 *  asked for anew, so what was missed is in the snapshot. `create: false` only looks: a conversation not yet begun is
 *  not begun by being looked at, and nothing is known of it (the server says there is none). */
export function useClaude(convId: string, { create = true }: { create?: boolean } = {}) {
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
  // what was sent and Claude Code has not yet said back: shown at once, as the translator's, until it does
  const [sending, setSending] = useState<Sending[]>([])

  useEffect(
    () =>
      live().listen({
        onOpen: () => live().send(create ? { type: "start", convId } : { type: "open", convId }),
        onMessage: (message) => {
          if (message.type === "snapshot" && message.convId === convId) {
            setConversation(message.state)
            setAsks(message.asks)
            setChoice(message.choice)
            setTitle(message.title)
            setPending(false)
            setSending((sending) => afterSnapshot(sending, message.state))
          } else if (message.type === "message" && message.convId === convId) {
            // before the snapshot there is nothing to fold onto: the snapshot will hold what these said
            setConversation((state) => (state ? applyMessage(state, message.message) : state))
            setPending(false)
            // said back: from here on it is the conversation's
            setSending((sending) => afterMessage(sending, message.message))
          } else if (message.type === "titled" && message.convId === convId) {
            setTitle(message.title)
          } else if (message.type === "ask" && message.convId === convId) {
            setAsks((asks) => [...asks.filter((ask) => ask.toolUseId !== message.ask.toolUseId), message.ask])
          } else if (message.type === "asked" && message.convId === convId) {
            setAsks((asks) => asks.filter((ask) => ask.toolUseId !== message.toolUseId))
          } else if (message.type === "error" && message.convId === convId) {
            setError(message.message)
            setPending(false)
            // it may not have gone: not shown as sent. (If it had, Claude Code says it back, and it is there again.)
            setSending([])
          }
        },
      }),
    [convId, create],
  )

  return {
    conversation,
    asks,
    error,
    working: pending || conversation?.status === "running",
    /** What was sent and Claude Code has not yet said back. */
    sending,
    /** Say something to Claude, with where in the book the translator is, if they are somewhere. It is shown at once,
     *  under the uuid made for it here: Claude Code says it back under the same one, and it is the conversation's. */
    send(text: string, place: Place | null) {
      const uuid = crypto.randomUUID()
      setError(null)
      setPending(true)
      setSending((sending) => [...sending, { uuid, text }])
      live().send({ type: "send", convId, text, place, uuid })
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
