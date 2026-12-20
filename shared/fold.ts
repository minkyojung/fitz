// What a conversation with Claude is, made from what Claude Code says: a pure fold over the SDK's messages. The server
// folds them as they come; the page is given the server's state and folds the same messages on from there, so a window
// opened in the middle of a turn ends where the server is. A conversation read back from Claude Code's file is folded
// by the same function (those messages have the same shape, without the stream and without the turns' ends).
//
// Messages are taken as they come off the wire — unknown shapes — and anything this does not know is skipped: a newer
// Claude Code may say more. The shapes relied on were recorded from SDK 0.3.332 (server/agent/fixtures).

import type { Checks } from "./checks.ts"

export type Item =
  /** What the translator said. `uuid` is the message's own: a turn's record is kept under it. */
  | { type: "user"; uuid: string; text: string }
  /** Claude's thinking. `ms`: how long it took — from what came before it, said or told, to its end, by Claude Code's
   *  own times, which the stream and the file have alike; null where either is not known. `uuid`, on this and Claude's
   *  other blocks: the message it came in (the same in the stream and the file), by which Claude Code takes it back. */
  | { type: "thinking"; text: string; ms: number | null; uuid?: string }
  | { type: "text"; text: string; uuid?: string }
  /** A tool Claude used. `result` is what the tool answered, as data where it was data. */
  | { type: "tool"; id: string; name: string; input: unknown; status: "running" | "done" | "error"; result: unknown; uuid?: string }
  /** A model declined to answer: answered by another in its place from here on (`fallback`), or by none. `explanation`:
   *  the API's words on why, to show and never to read. Said live; whether the file keeps it has not been seen. */
  | { type: "refusal"; model: string; fallback: string | null; explanation: string | null }
  /** A line Claude Code put in the conversation, by how loud it is ("info", which it keeps to its own transcript view,
   *  is not taken). `toolUseId`: a tool's progress, said again in place of the last for it. */
  | { type: "notice"; level: "notice" | "suggestion" | "warning"; content: string; toolUseId: string | null }
  /** A turn's end: the message that began it, how it ended ("completed", "stopped", or Claude Code's own word), how
   *  long it took and what it cost. Not in Claude Code's file: kept by the app. `checks` is the app's own verdict on
   *  what was written in it — nothing Claude Code says, so the fold leaves it empty and the host puts it in. */
  | { type: "turn"; userUuid: string | null; reason: string; isError: boolean; ms: number | null; cost: number | null; checks: Checks | null }
  /** Claude Code compacted the conversation: what came before is, to Claude, its summary from here on. How it was done
   *  (by itself as the window filled, or asked) and the tokens before and after, as it said them live — the file keeps
   *  none of that, only the summary, so read back they are null. `error`: the compaction failed, and why. */
  | { type: "compact"; trigger: "auto" | "manual" | null; before: number | null; after: number | null; ms: number | null; summary: string | null; error: string | null }

/** The plan's limit as Claude Code last said it (claude.ai subscriptions): allowed, nearing it, or reached. `window`:
 *  which limit ("five_hour", "seven_day"…); `resetsAt`: when it resets, in seconds since 1970; `utilization`: how much of
 *  it is used, 0 to 1 — each when said. */
export interface Limit {
  status: "allowed" | "allowed_warning" | "rejected"
  window: string | null
  resetsAt: number | null
  utilization: number | null
}

/** A request to the API that failed and is tried again: which try this is, of how many, after how long, and why (the
 *  SDK's error code, "overloaded"…). */
export interface Retry {
  attempt: number
  max: number
  delayMs: number
  error: string | null
}

export interface Conversation {
  /** Claude Code's id for the conversation; null before its first word. */
  sessionId: string | null
  model: string | null
  status: "idle" | "running"
  /** Claude Code is compacting the conversation right now. */
  compacting: boolean
  /** The plan's limit as last said; null until it is. */
  limit: Limit | null
  /** A request being tried again right now; gone once anything more of the turn comes. */
  retry: Retry | null
  items: Item[]
  /** What is being written right now, as far as it has come: Claude's words or thinking, or what it is giving a tool —
   *  the tool call's id and name, and its input as far as it has come (JSON, not yet whole). Thinking says about how many
   *  tokens it has come to (`tokens`: Claude Code's estimate, for progress only; none until it says). */
  live: { kind: "text"; text: string } | { kind: "thinking"; text: string; tokens: number | null } | { kind: "tool"; id: string; name: string; text: string } | null
  /** When Claude Code last said or was told something of the conversation, by its own clock (ms since 1970): what a
   *  thinking's time is counted from. Null until a message with a time has come. */
  said: number | null
  /** What of the conversation Claude Code could not save, said as it exits: why ("ENOSPC": the disk full), and what
   *  ("transcript", the conversation's file; "global_config", its own settings). Null while nothing was lost. */
  lost: { code: string; what: string[] } | null
  /** What the conversation's turns have cost so far, in dollars (an estimate; Claude Code reports a running total). */
  spent: number
  /** Claude Code's own error in the turn under way ("authentication_failed", "rate_limit"…), said in place of an
   *  answer; the turn's end is named by it. */
  error: string | null
}

export const emptyConversation: Conversation = { sessionId: null, model: null, status: "idle", compacting: false, limit: null, retry: null, items: [], live: null, said: null, lost: null, spent: 0, error: null }

type Json = Record<string, unknown>
const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value)
const text = (value: unknown) => (typeof value === "string" ? value : "")
const count = (value: unknown) => (typeof value === "number" ? value : null)
/** A compaction, as far as what says it goes. */
const compaction = (more: Partial<Extract<Item, { type: "compact" }>>): Item => ({ type: "compact", trigger: null, before: null, after: null, ms: null, summary: null, error: null, ...more })
/** What Claude Code writes of a slash command run in the conversation (/compact): the command, and what it printed. */
const COMMAND = /^<(command-name|local-command-)/

/** What a tool answered: its text, read as JSON where it is JSON. The same from the stream and from the file — the
 *  stream's structured copy is not used, since the file has none. */
function toolResult(block: Json): unknown {
  const content = block.content
  const said = typeof content === "string" ? content : Array.isArray(content) ? content.map((part) => (isObject(part) ? text(part.text) : "")).join("") : ""
  try {
    return JSON.parse(said)
  } catch {
    return said
  }
}

const LIMIT_STATUSES = ["allowed", "allowed_warning", "rejected"] as const

/** When a message was said, by Claude Code's clock (its time, ISO, live and in the file alike) — of what passes between
 *  Claude and the translator or a tool alone: Claude's blocks, the translator's words, a tool's answer. Not what Claude
 *  Code adds of its own (a compaction's summary, a slash command's record, what the app says back as a turn would end):
 *  those it says one way live and another in the file (the app's words a synthetic message live, a line of its own,
 *  2 ms on, in the file), and out of order. */
function saidAt(message: Json): number | null {
  if (message.type !== "user" && message.type !== "assistant") return null
  if (message.isSynthetic === true || message.isCompactSummary === true) return null
  const content = isObject(message.message) ? message.message.content : null
  if (typeof content === "string" && COMMAND.test(content)) return null
  const at = typeof message.timestamp === "string" ? Date.parse(message.timestamp) : NaN
  return Number.isFinite(at) ? at : null
}

export function applyMessage(state: Conversation, message: unknown): Conversation {
  if (!isObject(message)) return state
  const at = saidAt(message)
  const next = apply(state, message, at)
  return at === null || at === next.said ? next : { ...next, said: at }
}

function apply(state: Conversation, message: Json, at: number | null): Conversation {
  // a request tried again is over once anything more of the turn comes
  if (state.retry && (message.type === "stream_event" || message.type === "assistant" || message.type === "result")) state = { ...state, retry: null }
  switch (message.type) {
    case "rate_limit_event": {
      const info = isObject(message.rate_limit_info) ? message.rate_limit_info : {}
      const status = LIMIT_STATUSES.find((s) => s === info.status)
      if (!status) return state
      return { ...state, limit: { status, window: text(info.rateLimitType) || null, resetsAt: count(info.resetsAt), utilization: count(info.utilization) } }
    }

    case "system": {
      if (message.subtype === "init") return { ...state, sessionId: text(message.session_id) || state.sessionId, model: text(message.model) || state.model }
      if (message.subtype === "session_state_changed" && (message.state === "running" || message.state === "idle")) return { ...state, status: message.state }
      // compacting starts with a status, and ends with another that says how it went: on success, the boundary follows
      if (message.subtype === "status") {
        const compacting = message.status === "compacting"
        if (message.compact_result === "failed") return { ...state, compacting, items: [...state.items, compaction({ error: text(message.compact_error) || "it failed" })] }
        return compacting === state.compacting ? state : { ...state, compacting }
      }
      // about how many tokens the thinking being written has come to: a running count of its own
      if (message.subtype === "thinking_tokens") {
        const tokens = count(message.estimated_tokens)
        return state.live?.kind === "thinking" && tokens !== null ? { ...state, live: { ...state.live, tokens } } : state
      }
      // a model that declined, and another that answers in its place: what the declined one had said is taken back.
      // (A subagent's — scope "local" — leaves the conversation's model as it was: this app runs none.)
      if (message.subtype === "model_refusal_fallback" && message.scope !== "local") {
        const retracted = new Set(Array.isArray(message.retracted_message_uuids) ? message.retracted_message_uuids : [])
        const items = state.items.filter((item) => !("uuid" in item && item.uuid !== undefined && retracted.has(item.uuid)))
        const refusal: Item = { type: "refusal", model: text(message.original_model), fallback: text(message.fallback_model) || null, explanation: text(message.api_refusal_explanation) || null }
        return { ...state, items: [...items, refusal], live: null }
      }
      if (message.subtype === "model_refusal_no_fallback") {
        return { ...state, items: [...state.items, { type: "refusal", model: text(message.original_model), fallback: null, explanation: text(message.api_refusal_explanation) || null }], live: null }
      }
      if (message.subtype === "informational") {
        const level = (["notice", "suggestion", "warning"] as const).find((l) => l === message.level)
        const content = text(message.content)
        if (!level || !content.trim()) return state
        const toolUseId = text(message.tool_use_id) || null
        const notice: Item = { type: "notice", level, content, toolUseId }
        const at = toolUseId ? state.items.findLastIndex((i) => i.type === "notice" && i.toolUseId === toolUseId) : -1
        return { ...state, items: at >= 0 ? state.items.with(at, notice) : [...state.items, notice] }
      }
      if (message.subtype === "session_writes_lost") {
        const what = Array.isArray(message.lost) ? message.lost.filter((w): w is string => typeof w === "string") : []
        return { ...state, lost: { code: text(message.error_code) || "unknown", what } }
      }
      if (message.subtype === "api_retry") return { ...state, retry: { attempt: count(message.attempt) ?? 1, max: count(message.max_retries) ?? 0, delayMs: count(message.retry_delay_ms) ?? 0, error: text(message.error) || null } }
      if (message.subtype === "compact_boundary") {
        const meta = isObject(message.compact_metadata) ? message.compact_metadata : {}
        const trigger = meta.trigger === "auto" || meta.trigger === "manual" ? meta.trigger : null
        return { ...state, compacting: false, items: [...state.items, compaction({ trigger, before: count(meta.pre_tokens), after: count(meta.post_tokens), ms: count(meta.duration_ms) })] }
      }
      return state
    }

    case "stream_event": {
      const event = message.event
      if (!isObject(event)) return state
      if (event.type === "content_block_start" && isObject(event.content_block)) {
        const block = event.content_block
        if (block.type === "text") return { ...state, live: { kind: "text", text: "" } }
        if (block.type === "thinking") return { ...state, live: { kind: "thinking", text: "", tokens: null } }
        if (block.type === "tool_use") return { ...state, live: { kind: "tool", id: text(block.id), name: text(block.name), text: "" } }
        return state
      }
      if (event.type === "content_block_delta" && isObject(event.delta) && state.live) {
        const { delta } = event
        const { live } = state
        const piece =
          live.kind === "tool" ? (delta.type === "input_json_delta" ? text(delta.partial_json) : "")
          : delta.type === "text_delta" ? text(delta.text)
          : delta.type === "thinking_delta" ? text(delta.thinking)
          : ""
        return piece ? { ...state, live: { ...live, text: live.text + piece } } : state
      }
      return state
    }

    // a finished block of Claude's: it takes the place of what was being written
    case "assistant": {
      if (!isObject(message.message) || !Array.isArray(message.message.content)) return state
      // Claude Code's words in Claude's place ("Not logged in · Please run /login"): not Claude's, and not shown as its.
      // The stream gives the error's code; the file keeps the words alone, and the model they are put under.
      if (message.message.model === "<synthetic>") return { ...state, live: null, error: text(message.error) || state.error }
      const added: Item[] = []
      const uuid = text(message.uuid) ? { uuid: text(message.uuid) } : {}
      for (const block of message.message.content) {
        if (!isObject(block)) continue
        if (block.type === "text") added.push({ type: "text", text: text(block.text), ...uuid })
        else if (block.type === "thinking") {
          const ms = at !== null && state.said !== null ? at - state.said : null
          added.push({ type: "thinking", text: text(block.thinking), ms: ms !== null && ms >= 0 ? ms : null, ...uuid })
        }
        else if (block.type === "tool_use") added.push({ type: "tool", id: text(block.id), name: text(block.name), input: block.input ?? {}, status: "running", result: null, ...uuid })
      }
      return added.length ? { ...state, items: [...state.items, ...added], live: null } : state
    }

    case "user": {
      if (!isObject(message.message)) return state
      const content = message.message.content
      // what the translator said: a string. (Claude Code's own notes to itself — "[Request interrupted by user]" — come
      // as blocks of text, and are not the translator's words.)
      if (typeof content === "string") {
        // a compaction's summary, written by Claude Code: live it comes marked synthetic after the boundary, and goes
        // with it; read back, the file has no boundary of use and marks the summary, which stands for the compaction
        if (message.isCompactSummary === true || message.isSynthetic === true) {
          const last = state.items.at(-1)
          if (last?.type === "compact" && last.summary === null) return { ...state, items: state.items.with(-1, { ...last, summary: content }) }
          return message.isCompactSummary === true ? { ...state, items: [...state.items, compaction({ summary: content })] } : state
        }
        // a slash command, and what it printed: Claude Code's record of it, not words for anyone
        if (COMMAND.test(content)) return state
        return { ...state, items: [...state.items, { type: "user", uuid: text(message.uuid), text: content }] }
      }
      if (!Array.isArray(content)) return state
      let items = state.items
      for (const block of content) {
        if (!isObject(block) || block.type !== "tool_result") continue
        const at = items.findIndex((i) => i.type === "tool" && i.id === block.tool_use_id)
        const tool = items[at]
        if (tool?.type !== "tool") continue
        items = items.with(at, { ...tool, status: block.is_error === true ? "error" : "done", result: toolResult(block) })
      }
      return items === state.items ? state : { ...state, items }
    }

    case "result": {
      // a turn the translator stopped is not an error, whatever Claude Code calls it
      const stopped = text(message.terminal_reason).startsWith("aborted")
      const total = typeof message.total_cost_usd === "number" ? message.total_cost_usd : null
      const turn: Item = {
        type: "turn",
        userUuid: text(message.user_message_uuid) || null,
        reason: stopped ? "stopped" : state.error ?? (text(message.terminal_reason) || text(message.subtype) || "ended"),
        isError: !stopped && message.is_error === true,
        ms: typeof message.duration_ms === "number" ? message.duration_ms : null,
        // Claude Code reports the running total of its process; the turn's own cost is what it added
        cost: total === null ? null : Math.max(0, total - state.spent),
        checks: null,
      }
      return { ...state, status: "idle", live: null, items: [...state.items, turn], spent: total ?? state.spent, error: null }
    }

    default:
      return state
  }
}

export const foldAll = (messages: unknown[], from: Conversation = emptyConversation): Conversation => messages.reduce(applyMessage, from)

/** A turn's end as the app kept it (the book's `agent_turn`), under the message that began the turn. */
export interface KeptTurn {
  userUuid: string
  reason: string
  isError: boolean
  ms: number | null
  cost: number | null
  checks: Checks | null
}

/** A conversation read back from Claude Code's file, with the turns' ends the app kept put back where they were: each
 *  after the last thing said in the turn its message began. The file holds no turn's end, and nothing of the stream. */
export function foldStored(messages: unknown[], turns: KeptTurn[]): Conversation {
  const read = foldAll(messages)
  const kept = new Map(turns.map((turn) => [turn.userUuid, turn]))
  const items: Item[] = []
  let open: KeptTurn | undefined
  const end = () => {
    if (open) items.push({ type: "turn", userUuid: open.userUuid, reason: open.reason, isError: open.isError, ms: open.ms, cost: open.cost, checks: open.checks })
    open = undefined
  }
  for (const item of read.items) {
    // the next thing the translator said ends the turn before it
    if (item.type === "user") {
      end()
      open = kept.get(item.uuid)
    }
    items.push(item)
  }
  end()
  return { ...read, status: "idle", live: null, items, spent: turns.reduce((sum, turn) => sum + (turn.cost ?? 0), 0) }
}
