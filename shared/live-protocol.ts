// What the server and the page say over the live channel (one WebSocket at /live): a closed list, checked on receipt.
// The book's requests stay on HTTP (protocol.ts); this channel carries what the server has to say unasked.
import { z } from "zod"

import { Checks, Failure } from "./checks.ts"
import type { Conversation } from "./fold.ts"
import { Choice, EFFORTS, Effort, SIDES, Theme } from "./protocol.ts"

/** The book changed: a change was made, taken back or done again — by the translator or by Claude. Said to every page
 *  once it is committed; a page asks again for what it shows. */
export const BookChange = z.strictObject({
  opId: z.int(),
  /** The command, as logged. */
  name: z.string(),
  /** The paragraphs it touched. */
  segmentIds: z.array(z.int()),
  kind: z.enum(["do", "undo", "redo"]),
  actor: z.enum(["translator", "agent", "editor"]),
})
export type BookChange = z.infer<typeof BookChange>

/** A conversation with Claude as it stands (shared/fold.ts): what was said, and what is being written. */
const Item = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("user"), uuid: z.string(), text: z.string() }),
  z.strictObject({ type: z.literal("thinking"), text: z.string(), ms: z.number().nullable(), uuid: z.string().optional() }),
  z.strictObject({ type: z.literal("text"), text: z.string(), uuid: z.string().optional() }),
  z.strictObject({ type: z.literal("tool"), id: z.string(), name: z.string(), input: z.unknown(), status: z.enum(["running", "done", "error"]), result: z.unknown(), uuid: z.string().optional() }),
  z.strictObject({ type: z.literal("refusal"), model: z.string(), fallback: z.string().nullable(), explanation: z.string().nullable() }),
  z.strictObject({ type: z.literal("notice"), level: z.enum(["notice", "suggestion", "warning"]), content: z.string(), toolUseId: z.string().nullable() }),
  z.strictObject({ type: z.literal("turn"), userUuid: z.string().nullable(), reason: z.string(), isError: z.boolean(), ms: z.number().nullable(), cost: z.number().nullable(), checks: Checks.nullable() }),
  z.strictObject({ type: z.literal("compact"), trigger: z.enum(["auto", "manual"]).nullable(), before: z.number().nullable(), after: z.number().nullable(), ms: z.number().nullable(), summary: z.string().nullable(), error: z.string().nullable() }),
])
export const ConversationState = z.strictObject({
  sessionId: z.string().nullable(),
  model: z.string().nullable(),
  status: z.enum(["idle", "running"]),
  compacting: z.boolean(),
  limit: z.strictObject({ status: z.enum(["allowed", "allowed_warning", "rejected"]), window: z.string().nullable(), resetsAt: z.number().nullable(), utilization: z.number().nullable() }).nullable(),
  retry: z.strictObject({ attempt: z.number(), max: z.number(), delayMs: z.number(), error: z.string().nullable() }).nullable(),
  items: z.array(Item),
  live: z.union([z.strictObject({ kind: z.literal("text"), text: z.string() }), z.strictObject({ kind: z.literal("thinking"), text: z.string(), tokens: z.number().nullable() }), z.strictObject({ kind: z.literal("tool"), id: z.string(), name: z.string(), text: z.string() })]).nullable(),
  said: z.number().nullable(),
  lost: z.strictObject({ code: z.string(), what: z.array(z.string()) }).nullable(),
  spent: z.number(),
  error: z.string().nullable(),
})
// the schema and the fold's own type say the same thing, or this does not compile
export type ConversationState = z.infer<typeof ConversationState>
const _same: Conversation = {} as ConversationState
const _back: ConversationState = {} as Conversation
void _same
void _back

/** The tools Claude writes to the book with: every use is put to the translator first. Named here once, for the server
 *  that asks and the page that shows what was written. */
export const WRITE_TOOL_NAMES = ["set_translation", "edit_translation", "set_glossary_term", "add_translator_note", "set_note"] as const
export type WriteToolName = (typeof WRITE_TOOL_NAMES)[number]
/** The names as Claude Code knows them. */
export const WRITE_TOOLS: string[] = WRITE_TOOL_NAMES.map((name) => `mcp__fitz__${name}`)

/** What Claude is told of a write it was not let make, as its tool's answer: the translator said no, or the turn was
 *  stopped before they said anything. Kept in Claude Code's file with the rest, so the page knows such a write by it
 *  in a conversation read back too. */
export const DECLINED = "The translator declined this. Do not try it another way; ask, or carry on without it."
export const UNANSWERED = "The turn was stopped before the translator answered."

/** How the translator has a say in what Claude would write to the book, in a conversation (docs/proposals.md §3), as
 *  Claude Code's permission modes: `read`, Claude reads and answers and writes nothing; `ask`, each write is put to the
 *  translator then and there; `queue`, each write is put in the translator's proposals unasked, and Claude goes on —
 *  nothing is written until they take it. The conversation's, not the book's — what the book lets Claude do at all is
 *  its rules (protocol.ts AiRules) — and a conversation starts at `ask`. */
export const Mode = z.enum(["read", "ask", "queue"])
export type Mode = z.infer<typeof Mode>

/** A glossary term's forms: the agreed one, the others accepted (separated by commas), and what it names. */
const TermForms = z.strictObject({ translation: z.string(), aliases: z.string(), kind: z.string() })

/** What a write would do, worked out before the translator is asked — by what it writes. */
export const WritePreview = z.discriminatedUnion("kind", [
  /** A paragraph's translation. */
  z.strictObject({
    kind: z.literal("translation"),
    segmentId: z.int(),
    /** The translation as it is ("" for none) and as it would be. */
    before: z.string(),
    after: z.string(),
    /** The paragraph's status now. */
    status: z.string(),
    /** It was confirmed, and would go back to draft. */
    demoted: z.boolean(),
  }),
  /** A glossary term's forms: as they are (null, for a term not in the glossary) and as they would be. */
  z.strictObject({ kind: z.literal("term"), term: z.string(), before: TermForms.nullable(), after: TermForms }),
  /** A note's text: a translator's new one (noteId null), or one there — an author's translation, a translator's text. */
  z.strictObject({
    kind: z.literal("note"),
    segmentId: z.int(),
    noteId: z.int().nullable(),
    noteKind: z.enum(["author", "translator"]),
    /** The words of the translation it is placed at; null where it is not placed. */
    quote: z.string().nullable(),
    /** An author's note as the book has it, in English. */
    source: z.string().nullable(),
    /** Its text as it is (null for none) and as it would be. */
    before: z.string().nullable(),
    after: z.string(),
  }),
])
export type WritePreview = z.infer<typeof WritePreview>

/** A write Claude asks to make, put to the translator before it is made: which tool call, and what it would do. */
export const Ask = z.strictObject({
  /** The tool call's id: the same as the tool item's in the conversation. */
  toolUseId: z.string().min(1),
  /** The tool, by its own name. */
  tool: z.enum(WRITE_TOOL_NAMES),
  preview: WritePreview,
  /** What the checks would find if it were made (shared/rules): there only when they find something. */
  findings: z.array(Failure).min(1).optional(),
})
export type Ask = z.infer<typeof Ask>

/** The most of the words chosen that a place carries: the page cuts what is chosen to this. */
export const PLACE_WORDS = 1000

/** Where the translator is in the book as they send a message, told to Claude with it (docs/assistant.md §13): the
 *  chapter open, the paragraphs on screen, and the paragraph they were last in — and the words they chose there, if
 *  they chose some. Ids and the words only: the server reads the rest from the book, and trusts none of it. */
export const Place = z.strictObject({
  chapterId: z.int(),
  /** The first and the last paragraph on screen; null when none is. */
  onScreen: z.tuple([z.int(), z.int()]).nullable(),
  at: z.strictObject({ segmentId: z.int(), side: z.enum(SIDES), words: z.string().min(1).max(PLACE_WORDS).nullable() }).nullable(),
})
export type Place = z.infer<typeof Place>

/** How much of the context window a conversation uses, as Claude Code counts it: in all, and by what fills it (its
 *  system prompt, tools, the messages; the room kept for compacting; the space left). */
export const ContextUsage = z.strictObject({
  used: z.number(),
  max: z.number(),
  /** `used` of `max`, in percent, not rounded (past 100 once over the window). */
  percent: z.number(),
  rows: z.array(z.strictObject({ id: z.string(), name: z.string(), tokens: z.number(), kind: z.enum(["used", "free", "buffer", "deferred"]) })),
})
export type ContextUsage = z.infer<typeof ContextUsage>

/** How much of the plan's limits is used, as claude.ai says it: each window (the current session, the week, a model's
 *  week), its use 0 to 100, and when it resets (ISO 8601). */
export const PlanUsage = z.strictObject({
  windows: z.array(z.strictObject({ label: z.string(), percent: z.number(), resetsAt: z.string().nullable() })),
})
export type PlanUsage = z.infer<typeof PlanUsage>

/** A model Claude Code offers (its supportedModels(), one row a family): the id it is run and kept under, what it is
 *  called, and the efforts it can be run at, lowest first (none: it takes no effort). */
export const ModelChoice = z.strictObject({ value: z.string().min(1).max(200), name: z.string(), efforts: z.array(Effort) })
export type ModelChoice = z.infer<typeof ModelChoice>

// the model and effort, named where the app's settings are too (protocol.ts), and said here as they were
export { Choice, EFFORTS, Effort }

/** The page's id for a conversation: a uuid it made. */
const ConvId = z.string().min(1).max(100)

/** Page → server. */
export const ClientMessage = z.discriminatedUnion("type", [
  /** Begin a conversation under this id, or open it if there is one. Answered with its snapshot. */
  z.strictObject({ type: z.literal("start"), convId: ConvId }),
  /** Ask for a conversation as it stands: answered with its snapshot, or an error if there is none. */
  z.strictObject({ type: z.literal("open"), convId: ConvId }),
  /** Say something to Claude, and where in the book the translator is as they say it: told to Claude beside it. */
  z.strictObject({ type: z.literal("send"), convId: ConvId, text: z.string().min(1).max(20_000), place: Place.nullable().optional(), uuid: z.uuid() }),
  /** Stop the turn under way. */
  z.strictObject({ type: z.literal("stop"), convId: ConvId }),
  /** Ask for the conversations there are: answered with `conversations`. */
  z.strictObject({ type: z.literal("list") }),
  /** Ask which models Claude Code offers: answered with `models`. For a conversation, its running Claude Code is
   *  asked; for none (the settings), what any last said. */
  z.strictObject({ type: z.literal("models"), convId: ConvId.optional() }),
  /** Choose the model and effort the conversation's Claude is run at: answered with its snapshot, to every page. */
  z.strictObject({ type: z.literal("choose"), convId: ConvId, choice: Choice }),
  /** Ask how much the conversation's context and the plan's limits are used: answered with `usage`. */
  z.strictObject({ type: z.literal("usage"), convId: ConvId }),
  /** The translator's answer to a write Claude asked to make. */
  z.strictObject({ type: z.literal("answer"), convId: ConvId, toolUseId: z.string().min(1).max(200), decision: z.enum(["allow", "deny"]) }),
  /** Set the conversation's mode, from its next write on: answered with its snapshot, to every page. */
  z.strictObject({ type: z.literal("mode"), convId: ConvId, mode: Mode }),
])
export type ClientMessage = z.infer<typeof ClientMessage>

/** Server → page. */
export const ServerMessage = z.discriminatedUnion("type", [
  /** The first message on every connection. A boot id other than the one the page knew means the server started
   *  again: what the page holds is from before, and it asks for everything again. */
  z.strictObject({ type: z.literal("hello"), protocol: z.int(), bootId: z.string().min(1) }),
  z.strictObject({ type: z.literal("changed"), change: BookChange }),
  /** A conversation as it stands. What the page held of it is replaced; messages for it before this one are in it. */
  z.strictObject({ type: z.literal("snapshot"), convId: ConvId, state: ConversationState, working: z.boolean(), asks: z.array(Ask), choice: Choice, mode: Mode, title: z.string().nullable() }),
  /** A conversation's name, given as something is first said in it: only that — what it is doing is the snapshot's and
   *  the messages' to say. */
  z.strictObject({ type: z.literal("titled"), convId: ConvId, title: z.string() }),
  /** The models Claude Code offers, as last said by any (null when none has said yet). */
  z.strictObject({ type: z.literal("models"), convId: ConvId.optional(), models: z.array(ModelChoice).nullable() }),
  /** One message from Claude Code, as it came, to be folded onto the conversation's snapshot. */
  z.strictObject({ type: z.literal("message"), convId: ConvId, message: z.unknown() }),
  /** The conversations something was said in, the one used last first. `usedAt` is UTC ("YYYY-MM-DD HH:MM:SS"). */
  z.strictObject({ type: z.literal("conversations"), conversations: z.array(z.strictObject({ id: ConvId, title: z.string().nullable(), usedAt: z.string() })) }),
  /** Claude asks to make a write: it waits until the translator answers, or the turn is stopped. */
  z.strictObject({ type: z.literal("ask"), convId: ConvId, ask: Ask }),
  /** A write that was asked about no longer is: answered, or withdrawn ("cancelled") when the turn stopped. */
  /** How much is used: the context while the conversation's Claude Code runs (null when it does not), and the plan's
   *  limits as last said (null when they never were, or cannot be read). */
  z.strictObject({ type: z.literal("usage"), convId: ConvId, context: ContextUsage.nullable(), plan: PlanUsage.nullable() }),
  z.strictObject({ type: z.literal("asked"), convId: ConvId, toolUseId: z.string(), decision: z.enum(["allow", "deny", "cancelled"]) }),
  /** What the page sent could not be taken, or a conversation's Claude Code failed. */
  z.strictObject({ type: z.literal("error"), convId: ConvId.optional(), message: z.string() }),
  /** The window's theme changed, in the menu or as a page asked. */
  z.strictObject({ type: z.literal("theme"), theme: Theme }),
])
export type ServerMessage = z.infer<typeof ServerMessage>
