// What the server and the page say over the live channel (one WebSocket at /live): a closed list, checked on receipt.
// The book's requests stay on HTTP (protocol.ts); this channel carries what the server has to say unasked.
import { z } from "zod"

import type { Conversation } from "./fold.ts"

/** The book changed: a change was made, taken back or done again — by the translator or by Claude. Said to every page
 *  once it is committed; a page asks again for what it shows. */
export const BookChange = z.strictObject({
  opId: z.int(),
  /** The command, as logged. */
  name: z.string(),
  /** The paragraphs it touched. */
  segmentIds: z.array(z.int()),
  kind: z.enum(["do", "undo", "redo"]),
  actor: z.enum(["translator", "agent"]),
})
export type BookChange = z.infer<typeof BookChange>

/** A conversation with Claude as it stands (shared/fold.ts): what was said, and what is being written. */
const Item = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("user"), uuid: z.string(), text: z.string() }),
  z.strictObject({ type: z.literal("thinking"), text: z.string() }),
  z.strictObject({ type: z.literal("text"), text: z.string() }),
  z.strictObject({ type: z.literal("tool"), id: z.string(), name: z.string(), input: z.unknown(), status: z.enum(["running", "done", "error"]), result: z.unknown() }),
  z.strictObject({ type: z.literal("turn"), userUuid: z.string().nullable(), reason: z.string(), isError: z.boolean(), ms: z.number().nullable(), cost: z.number().nullable() }),
])
export const ConversationState = z.strictObject({
  sessionId: z.string().nullable(),
  model: z.string().nullable(),
  status: z.enum(["idle", "running"]),
  items: z.array(Item),
  live: z.strictObject({ kind: z.enum(["text", "thinking"]), text: z.string() }).nullable(),
  spent: z.number(),
})
// the schema and the fold's own type say the same thing, or this does not compile
export type ConversationState = z.infer<typeof ConversationState>
const _same: Conversation = {} as ConversationState
const _back: ConversationState = {} as Conversation
void _same
void _back

/** The page's id for a conversation: a uuid it made. */
const ConvId = z.string().min(1).max(100)

/** Page → server. */
export const ClientMessage = z.discriminatedUnion("type", [
  /** Begin a conversation under this id, or open it if there is one. Answered with its snapshot. */
  z.strictObject({ type: z.literal("start"), convId: ConvId }),
  /** Ask for a conversation as it stands: answered with its snapshot, or an error if there is none. */
  z.strictObject({ type: z.literal("open"), convId: ConvId }),
  /** Say something to Claude. */
  z.strictObject({ type: z.literal("send"), convId: ConvId, text: z.string().min(1).max(20_000) }),
  /** Stop the turn under way. */
  z.strictObject({ type: z.literal("stop"), convId: ConvId }),
])
export type ClientMessage = z.infer<typeof ClientMessage>

/** Server → page. */
export const ServerMessage = z.discriminatedUnion("type", [
  /** The first message on every connection. A boot id other than the one the page knew means the server started
   *  again: what the page holds is from before, and it asks for everything again. */
  z.strictObject({ type: z.literal("hello"), protocol: z.int(), bootId: z.string().min(1) }),
  z.strictObject({ type: z.literal("changed"), change: BookChange }),
  /** A conversation as it stands. What the page held of it is replaced; messages for it before this one are in it. */
  z.strictObject({ type: z.literal("snapshot"), convId: ConvId, state: ConversationState, working: z.boolean() }),
  /** One message from Claude Code, as it came, to be folded onto the conversation's snapshot. */
  z.strictObject({ type: z.literal("message"), convId: ConvId, message: z.unknown() }),
  /** What the page sent could not be taken, or a conversation's Claude Code failed. */
  z.strictObject({ type: z.literal("error"), convId: ConvId.optional(), message: z.string() }),
])
export type ServerMessage = z.infer<typeof ServerMessage>
