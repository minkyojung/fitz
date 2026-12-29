// The conversations with Claude, as the server holds them: one Claude Code per conversation, started when something
// is first said and kept between turns. The host folds what Claude Code says into the conversation's state, keeps
// what the app must keep itself (the session id, each turn's end, a copy of the conversation's file), and passes every
// message on to whoever watches. A conversation from before this run of the server is read back from Claude Code's
// file, with the turns' ends put back, and gone on with under the same session.
import { join } from "node:path"

import type { CanUseTool, PermissionResult } from "@anthropic-ai/claude-agent-sdk"

import { applyMessage, emptyConversation, foldStored, type Conversation } from "../../shared/fold.ts"
import type { Checks, Failure } from "../../shared/checks.ts"
import { DECLINED, Effort, UNANSWERED, WRITE_TOOL_NAMES, type Ask, type Choice, type ContextUsage, type Mode, type ModelChoice, type Place, type PlanUsage, type WritePreview } from "../../shared/live-protocol.ts"
import { RequestError, type BookReader } from "../book.ts"
import type { Writer } from "../commands.ts"
import type { SettingsStore } from "../settings.ts"
import { checkTranslations, checkWrite, reasonFor } from "./checks.ts"
import { fitEffort, startingChoice } from "./models.ts"
import { egressLog, type Sent } from "./egress.ts"
import type { SessionStore } from "./keep.ts"
import { describePlace } from "./place.ts"
import type { Records } from "./records.ts"
import { DEFAULTS, TRANSLATOR_PRINCIPLES, askModels as askClaudeCode, askPlan as askClaudeCodePlan, openSession as startClaudeCode, type Session, type SessionConfig } from "./session.ts"
import { planOf, type Plan } from "./usage.ts"
import { INBOX_TOOLS, previewWrite, proposeWrite } from "./tools.ts"
import { WEB_TOOLS, webRefusal } from "./web.ts"

/** A conversation as it stands. */
export interface Snapshot {
  convId: string
  state: Conversation
  /** A turn is under way. */
  working: boolean
  /** The writes Claude is waiting to be allowed. */
  asks: Ask[]
  /** The model and effort the conversation's Claude is run at, as chosen for it. */
  choice: Choice
  /** How the translator has a say in what Claude would write. */
  mode: Mode
  /** The conversation's name; null until something is said in it. */
  title: string | null
}

export type HostEvent =
  | ({ type: "snapshot" } & Snapshot)
  /** One message from Claude Code, as it came: the page folds it as the host did. */
  | { type: "message"; convId: string; message: unknown }
  /** Claude asks to make a write, and waits. */
  | { type: "ask"; convId: string; ask: Ask }
  /** A write asked about no longer is: answered, or withdrawn. */
  | { type: "asked"; convId: string; toolUseId: string; decision: Decision }
  | { type: "error"; convId: string; message: string }
  /** The conversation's name, as it is given. Not a snapshot: said before Claude Code has begun, a snapshot would say it
   *  is not at work. */
  | { type: "titled"; convId: string; title: string }

/** How many times what Claude wrote in a turn is sent back to it; then what is left wrong is the translator's. */
const TRIES = 3

/** What the app knows of the turn under way: what Claude wrote in it, and what the checks found. It begins when the one
 *  before has ended — not when something is said, which may be in the middle of one. */
interface Turn {
  /** The paragraphs written: each as it was when the turn began, and the version Claude's last write left it at. */
  wrote: Map<number, { before: string; version: number }>
  /** Claude wrote since it was last sent back. One that did not has left what is wrong as it is. */
  rewrote: boolean
  /** The paragraphs looked at by the last check, and what each check found. */
  checked: number[]
  rounds: Failure[][]
  /** The last check let the turn end, and nothing was written since: what it found is the verdict. */
  judged: boolean
  error: string | null
}
const newTurn = (): Turn => ({ wrote: new Map(), rewrote: false, checked: [], rounds: [], judged: false, error: null })

/** The verdict on a turn that has ended: null when there was nothing to judge — nothing of Claude's written, or the
 *  translator stopped it. One that could not be checked says so; it is not a pass. */
function verdictOf(turn: Turn, reason: string): Checks | null {
  if (!turn.wrote.size || reason === "stopped") return null
  const byId = (ids: Iterable<number>) => [...ids].sort((a, b) => a - b)
  const error = turn.error ?? (turn.judged ? null : "the turn ended before it could be checked")
  if (error) return { checked: byId(turn.wrote.keys()), rounds: turn.rounds, error }
  if (!turn.checked.length) return null
  // each at the version it was checked at: the version Claude's last write left it at, as nothing was written since
  const checked = byId(turn.checked)
  return { checked, rounds: turn.rounds, versions: Object.fromEntries(checked.map((id) => [id, turn.wrote.get(id)!.version])) }
}

/** What the translator said to a write Claude asked to make — or that the turn stopped before they said anything. */
export type Decision = "allow" | "deny" | "cancelled"

/** Claude Code's answer for each decision. */
export const permission = (decision: Decision, input: Record<string, unknown>): PermissionResult =>
  decision === "allow" ? { behavior: "allow", updatedInput: input } : { behavior: "deny", message: decision === "deny" ? DECLINED : UNANSWERED }

/** What a write does to the book, as the book's rules name it (docs/proposals.md §3): not which tool, but what happens —
 *  a translation written where there was none is a draft, one changed is a phrase. */
const targetOf = (preview: WritePreview): "draft" | "phrase" | "note" | "glossary" =>
  preview.kind === "translation" ? (preview.before.trim() ? "phrase" : "draft") : preview.kind === "note" ? "note" : "glossary"
/** What Claude is told of what the book's rules, or the conversation's mode, do not let it do: nobody was asked, and it
 *  is not to be tried another way. */
const OFF = { web: "use the web", draft: "write a translation where a paragraph has none", phrase: "change a translation", note: "write notes", wiki: "put anything in the wiki's inbox", glossary: "change the glossary" }
const ruledOut = (target: keyof typeof OFF) =>
  `The book's rules do not let Claude ${OFF[target]}: the translator turned it off. Do not try it another way; say what you would have done, or carry on without it.`
export const READ_ONLY = "This conversation is read-only: Claude reads and answers, and writes nothing to the book. Do not try it another way; say what you would write, or carry on without it."

export type AgentHost = ReturnType<typeof createAgentHost>

/** A conversation's name, until someone gives it a better one: how the first thing said in it begins. */
const titleOf = (text: string) => {
  const line = text.trim().split("\n")[0]!.trim()
  return line.length > 60 ? `${line.slice(0, 60).trimEnd()}…` : line
}

/** How long a Claude Code is left idle before it is ended. Each is some 225 MB, and nothing ends one of its own (the
 *  SDK's hosting guide); started again on the next message, it goes on with the same session in about 0.2 s, its cost
 *  going on from where it was (docs/assistant.md §8). */
const IDLE_MS = 10 * 60_000
/** Claude Code's errors of a sign-in (docs/assistant.md §8): signed in to nothing, or to an organization that may not. */
const SIGN_IN_ERRORS = new Set(["authentication_failed", "oauth_org_not_allowed"])

/** The model that answers in place of one that declined, when Claude Code says it runs the session at it from now on
 *  (system/model_refusal_fallback; a subagent's, scope "local", leaves the session's model as it was). */
function fallbackOf(message: unknown): string | null {
  if (typeof message !== "object" || message === null) return null
  const m = message as Record<string, unknown>
  if (m.type !== "system" || m.subtype !== "model_refusal_fallback" || m.scope === "local") return null
  return typeof m.fallback_model === "string" && m.fallback_model ? m.fallback_model : null
}

export function createAgentHost({ book, writer, records, store, agentDir, settings, openSession = startClaudeCode, askModels = openSession === startClaudeCode ? () => askClaudeCode(agentDir) : async () => null, askPlan = openSession === startClaudeCode ? () => askClaudeCodePlan(agentDir) : async () => null, idleMs = IDLE_MS, egress = egressLog(join(agentDir, "egress.jsonl")) }: {
  book: BookReader
  writer: Writer
  records: Records
  /** Claude Code's files of the conversations: read back, kept, put back. */
  store: SessionStore
  /** Claude's working folder. */
  agentDir: string
  /** The app's settings: what a new conversation starts at, and the choice the translator made last, kept as they make
   *  it (docs/settings.md §2.2). None: every new conversation starts at the default. */
  settings?: Pick<SettingsStore, "get" | "save">
  /** How a Claude Code is started: the real one, or a stand-in that replays a recording. */
  openSession?: (config: SessionConfig) => Session
  /** How the models are asked while no conversation's Claude Code runs: of a Claude Code started for that alone — by
   *  default with the real one, and with a stand-in, none (a stand-in's own, or none at all). */
  askModels?: () => Promise<ModelChoice[] | null>
  /** How the plan's limits are asked with each model's week, once, when no answer has said them: of a Claude Code
   *  started for that alone, as askModels. */
  askPlan?: () => Promise<Plan | null>
  /** How long one is left idle before it is ended. */
  idleMs?: number
  /** Where what goes to the model is recorded: by default beside Claude's working folder's files, in egress.jsonl. */
  egress?: (sent: Sent) => void
}) {
  interface Held {
    state: Conversation
    session: Session | null
    /** The writes waiting for the translator, by tool call; `settle` gives Claude Code its answer. */
    asks: Map<string, { ask: Ask; settle: (decision: Decision) => void }>
    /** How the translator has a say in what Claude would write: this run of the server's, `ask` until it is set. */
    mode: Mode
    /** The writes put in the translator's proposals unasked (`queue`), by tool call, until their tools have gone by. */
    queued: Set<string>
    /** The turn under way, or the one to come. */
    turn: Turn
    /** What was said before this run of the server has been read back (or there was nothing to read). */
    read: boolean
    /** The reading under way, so that two who ask wait for the same one. */
    reading: Promise<void> | null
    /** The following of its Claude Code: done once that has gone and been seen to. */
    following: Promise<void> | null
    /** Its Claude Code is left idle: this ends it when its time is up. */
    idle: ReturnType<typeof setTimeout> | null
    /** Its idle Claude Code is being ended: done once it has gone and been seen to. A message waits for it. */
    ending: Promise<void> | null
    /** The notes of where the translator was, each with the message it goes with, in the order sent: Claude Code asks
     *  for one as it takes the message (docs/assistant.md §13). */
    notes: { text: string; note: string }[]
    /** The model and effort chosen for it, as kept: read once, when it is held, and kept with it as it is chosen —
     *  saying the conversation never reads the book (it is said as the host closes, too). */
    choice: Choice
    /** Its name, as kept: read when it is held, and kept with it as it is given one. Null until something is said. */
    title: string | null
  }
  /** The model and effort chosen for a conversation, from what is kept: an effort the prototype kept that is no level
   *  now is the default. */
  const choiceOf = (kept: { model: string; effort: string }): Choice => ({ model: kept.model, effort: Effort.catch(DEFAULTS.effort).parse(kept.effort) })
  const hold = (state: Conversation, read: boolean, choice: Choice, title: string | null): Held => ({ state, session: null, asks: new Map(), mode: "ask", queued: new Set(), turn: newTurn(), read, reading: null, following: null, idle: null, ending: null, notes: [], choice, title })
  const restless = (held: Held) => {
    if (held.idle) clearTimeout(held.idle)
    held.idle = null
  }
  /** End its Claude Code now, to be started again on the next message, which waits for it to have gone. Ended as on
   *  the app's quitting — let go, not killed: on its way out it writes the conversation's file. */
  const end = (convId: string, held: Held, session: Session, why: string) => {
    if (held.session !== session || held.ending) return
    restless(held)
    console.log(`the Claude Code of conversation ${convId} ${why}: ended, to be started again on the next message`)
    held.ending = session.close().then(() => held.following ?? undefined).finally(() => { held.ending = null })
  }
  /** Its Claude Code idle, and asking nothing: ended once the idle time is up, unless something is said meanwhile. */
  const rest = (convId: string, held: Held, session: Session) => {
    restless(held)
    if (held.state.status !== "idle" || held.asks.size) return
    held.idle = setTimeout(() => {
      held.idle = null
      end(convId, held, session, `was idle for ${Math.round(idleMs / 1000)} s`)
    }, idleMs)
    held.idle.unref?.()
  }
  const conversations = new Map<string, Held>()
  /** How much of the plan's limits is used, as any conversation's Claude Code last said. */
  let lastPlan: PlanUsage | null = null
  /** Each model's week (Fable's…), as last said: an answer that does not say them is shown with these (usage.ts). */
  let lastScoped: PlanUsage["windows"] | null = null
  /** The asking of a Claude Code started for each model's week, while it is under way: one for all who ask meanwhile. */
  let planning: Promise<Plan | null> | null = null
  /** The models Claude Code offers, as any last said. */
  let lastModels: ModelChoice[] | null = null
  /** The asking of a Claude Code started for that alone, while it is under way: one for all who ask meanwhile. */
  let cataloguing: Promise<ModelChoice[] | null> | null = null
  const watchers = new Set<(event: HostEvent) => void>()
  const say = (event: HostEvent) => {
    for (const heard of watchers) {
      try {
        heard(event)
      } catch (e) {
        console.error("a watcher of the conversations failed:", e)
      }
    }
  }
  const snapshot = (convId: string, held: Held): Snapshot => ({ convId, state: held.state, working: held.state.status === "running", asks: [...held.asks.values()].map((a) => a.ask), choice: held.choice, mode: held.mode, title: held.title })
  /** Nobody is left to answer: the turn stopped, or its Claude Code has gone. */
  const withdrawAsks = (held: Held) => {
    for (const { settle } of [...held.asks.values()]) settle("cancelled")
  }

  /** A use of a tool that is not a read: the one place it is decided (docs/proposals.md §3). Claude Code waits for what
   *  this resolves to. What the write would do is worked out first — one that cannot be made is refused here, with the
   *  reason, and nobody is asked. Then what the book's rules do not let Claude do, and any write in a read-only
   *  conversation, are refused unasked; a glossary term the rules let in unasked goes in; anything else is put to the
   *  translator. What it would write is proposed as it is put to them: the card is the proposal (§4) — allowed, it is
   *  taken as theirs; declined, turned down; left unanswered, it waits for them still. In a conversation that queues
   *  them, it is proposed and nobody is asked: its tool tells Claude so, and Claude goes on — nothing is written. What Claude puts in the wiki's inbox is not put to anyone — the inbox is itself what waits for the
   *  translator — unless the rules or a read-only conversation refuse it. A search or a page of the web is not put to
   *  anyone: it goes once it is recorded, unless it is refused (web.ts). The rules are read at each use: one changed
   *  mid-conversation holds from its next. */
  const asking = (convId: string, held: Held): CanUseTool => async (toolName, input, { signal, toolUseID }) => {
    if (WEB_TOOLS.includes(toolName)) {
      if (book.aiRules().web === "off") return { behavior: "deny", message: ruledOut("web") }
      const refused = webRefusal(toolName, input)
      if (refused) return { behavior: "deny", message: refused }
      try {
        egress({ convId, kind: "web", tool: toolName, toolUseId: toolUseID, text: JSON.stringify(input) })
      } catch (e) {
        // what is not recorded does not go
        console.error("a use of the web could not be recorded, and does not go:", e)
        return { behavior: "deny", message: "fitz could not record this use of the web, so it did not go." }
      }
      return permission("allow", input)
    }
    if (INBOX_TOOLS.includes(toolName)) {
      if (book.aiRules().wiki === "off") return { behavior: "deny", message: ruledOut("wiki") }
      if (held.mode === "read") return { behavior: "deny", message: READ_ONLY }
      // the inbox is a list of what waits to be taken or left: put there unasked, and nothing of the book or its wiki changes
      return permission("allow", input)
    }
    const tool = WRITE_TOOL_NAMES.find((name) => toolName === `mcp__fitz__${name}`)
    if (!tool) return { behavior: "deny", message: `${toolName} is not available in this conversation.` }
    let preview
    try {
      preview = previewWrite(book, tool, input)
    } catch (e) {
      if (e instanceof RequestError) return { behavior: "deny", message: e.message }
      throw e
    }
    // the answer is kept with what was proposed, a declined write too (docs/records.md §3.2): the paragraph's version
    // is read here, in the same breath as the preview
    const segmentId = preview.kind === "term" ? null : preview.segmentId
    const baseVersion = segmentId === null ? null : (book.segmentVersions([segmentId])[segmentId] ?? null)
    const decided = (decision: Decision, asked: boolean) =>
      record(convId, "The answer to a write Claude asked to make", () => records.addDecision({ toolUseId: toolUseID, conversationId: convId, model: held.choice.model, tool, decision, asked, input, preview, segmentId, baseVersion }))
    const rules = book.aiRules()
    const target = targetOf(preview)
    if (rules[target] === "off") return { behavior: "deny", message: ruledOut(target) }
    if (held.mode === "read") return { behavior: "deny", message: READ_ONLY }
    if (target === "glossary" && rules.glossary === "auto") {
      decided("allow", false)
      return permission("allow", input)
    }
    // what the checks would find in it, from the paragraph as the turn found it: said on the card (docs/assistant.md §7).
    // Checks that break do not keep the write from the translator: the turn's end says they could not be made.
    let findings: Failure[] = []
    try {
      if (preview.kind === "translation") findings = checkWrite(book, preview.segmentId, held.turn.wrote.get(preview.segmentId)?.before ?? preview.before, preview.after)
    } catch (e) {
      console.error("a write Claude asks to make could not be checked:", e)
    }
    let proposal: number
    try {
      proposal = proposeWrite({ book, writer, by: () => ({ conversationId: convId, model: held.choice.model }) }, tool, input, toolUseID)
    } catch (e) {
      if (e instanceof RequestError) return { behavior: "deny", message: e.message }
      throw e
    }
    // queued: the proposal is all there is to it — no card, no answer to keep; the translator takes it or not later
    if (held.mode === "queue") {
      held.queued.add(toolUseID)
      return permission("allow", input)
    }
    return new Promise((resolve) => {
      const ask: Ask = { toolUseId: toolUseID, tool, preview, ...(findings.length > 0 && { findings }) }
      const settle = (decision: Decision) => {
        if (!held.asks.delete(toolUseID)) return
        decided(decision, true)
        // declined, it is turned down as the translator's answer on this card; allowed, the tool takes it as it goes on
        if (decision === "deny") {
          try {
            writer.execute("rejectProposal", { id: proposal }, { actor: "translator", toolUseId: toolUseID })
          } catch (e) {
            console.error(`proposal ${proposal} could not be turned down: it waits for the translator`, e)
          }
        }
        say({ type: "asked", convId, toolUseId: toolUseID, decision })
        resolve(permission(decision, input))
      }
      held.asks.set(toolUseID, { ask, settle })
      say({ type: "ask", convId, ask })
      signal.addEventListener("abort", () => settle("cancelled"), { once: true })
      if (signal.aborted) settle("cancelled")
    })
  }

  /** The note to go with a message Claude Code is taking: the first one sent with those words, taken once and recorded
   *  as it goes. One that cannot be recorded throws, and goes without it. */
  const noteFor = (convId: string, held: Held, prompt: string): string | null => {
    const at = held.notes.findIndex((n) => n.text === prompt)
    if (at === -1) return null
    const { note } = held.notes.splice(at, 1)[0]!
    egress({ convId, kind: "context", text: note })
    return note
  }

  const wrote = (held: Held, segmentId: number, before: string, version: number) => {
    const { turn } = held
    turn.wrote.set(segmentId, { before: turn.wrote.get(segmentId)?.before ?? before, version })
    turn.rewrote = true
    turn.judged = false
  }
  /** Claude would end its turn: check what it wrote in it (docs/assistant.md §7). What to send back, the same turn going
   *  on; or null, and the turn ends. Never throws: a hook that does lets the turn end with no trace of it. */
  const checkTurn = (held: Held, signal: AbortSignal): string | null => {
    const { turn } = held
    if (!turn.wrote.size || signal.aborted) return null
    try {
      // a paragraph someone else has changed since is not Claude's any more
      const still = [...turn.wrote].filter(([id, { version }]) => book.getSegments([id])[0]!.version === version)
      const failures = checkTranslations(book, new Map(still.map(([id, { before }]) => [id, before])))
      const back = failures.length > 0 && turn.rounds.length < TRIES && turn.rewrote
      turn.checked = still.map(([id]) => id)
      turn.rounds.push(failures)
      turn.rewrote = false
      turn.judged = !back
      return back ? reasonFor(failures) : null
    } catch (e) {
      turn.error = `could not check: ${e instanceof Error ? e.message : String(e)}`
      console.error("the translations of a turn could not be checked:", e)
      return null
    }
  }

  /** The conversation, if this run of the server knows it or the book's records do. */
  const find = (convId: string) => {
    const known = conversations.get(convId)
    if (known) return known
    const record = records.conversation(convId)
    if (!record) return null
    // one from before this run: its session id is what the next message goes on with
    const conversation = hold({ ...emptyConversation, sessionId: record.sessionId, model: record.model }, record.sessionId === null, choiceOf(record), record.title)
    conversations.set(convId, conversation)
    return conversation
  }

  /** Read back what was said in a conversation before this run: Claude Code's file (put back first, if it was swept
   *  away), with the turns' ends the app kept. One that cannot be read is said so, and stays to be tried again. */
  const readBack = (convId: string, held: Held): Promise<void> => {
    if (held.read) return Promise.resolve()
    return (held.reading ??= (async () => {
      const { sessionId, model } = held.state
      try {
        if (!sessionId) return
        store.restore(sessionId)
        const messages = await store.read(sessionId)
        // a conversation has a session id only once something was said in it, and then its file holds that: nothing
        // read means the file is not there (the SDK gives an empty list for one, not an error — measured, 0.3.332)
        if (!messages.length) throw new Error("Claude Code has no file for it")
        const read = foldStored(messages, records.turns(sessionId))
        held.state = { ...read, sessionId, model }
        held.read = true
      } catch (e) {
        say({ type: "error", convId, message: `What was said in this conversation could not be read back: ${e instanceof Error ? e.message : String(e)}` })
      } finally {
        held.reading = null
      }
    })())
  }
  /** A copy of the conversation's file, against Claude Code's sweep. One that fails is reported; the conversation goes on. */
  const keep = (sessionId: string | null) => {
    try {
      if (sessionId) store.save(sessionId)
    } catch (e) {
      console.error(`the file of conversation ${sessionId} could not be kept:`, e)
    }
  }

  /** Keep something in the book's records. One that cannot be kept is told; the conversation goes on without it. */
  const record = (convId: string, what: string, write: () => void) => {
    try {
      write()
    } catch (e) {
      console.error(`${what} of conversation ${convId} could not be kept:`, e)
      say({ type: "error", convId, message: `${what} could not be kept: ${e instanceof Error ? e.message : String(e)}` })
    }
  }

  /** Read one Claude Code until it ends: fold, keep, pass on. */
  async function follow(convId: string, session: Session) {
    const conversation = conversations.get(convId)!
    try {
      for await (const message of session.messages) {
        const before = conversation.state
        let state = (conversation.state = applyMessage(before, message))
        const { sessionId } = state
        if (sessionId && sessionId !== before.sessionId) record(convId, "The conversation's session", () => records.setSession(convId, sessionId))
        const ended = state.items.length > before.items.length ? state.items.at(-1) : undefined
        let checks: Checks | null = null
        if (ended?.type === "turn") {
          checks = verdictOf(conversation.turn, ended.reason)
          conversation.turn = newTurn()
          if (checks) state = conversation.state = { ...state, items: state.items.with(-1, { ...ended, checks }) }
          if (sessionId && ended.userUuid) {
            const turn = { sessionId, userUuid: ended.userUuid, reason: ended.reason, isError: ended.isError, ms: ended.ms, cost: ended.cost, checks }
            record(convId, "The turn's end", () => records.addTurn(turn))
            keep(sessionId)
          }
        }
        say({ type: "message", convId, message })
        // a model that declined, and another answering in its place: Claude Code runs the session at that one from now
        // on, so the conversation's choice is that one — kept, and every page told, as a choice made here is
        const fallback = fallbackOf(message)
        if (fallback && fallback !== conversation.choice.model) {
          const effort = fitEffort(lastModels?.find((m) => m.value === fallback)?.efforts ?? [], conversation.choice.effort)
          conversation.choice = { model: fallback, effort }
          record(convId, "The conversation's model", () => records.choose(convId, fallback, effort))
          say({ type: "snapshot", ...snapshot(convId, conversation) })
        }
        // the verdict is the app's own: a page folds no message into it, and is given the conversation as it stands
        if (checks) say({ type: "snapshot", ...snapshot(convId, conversation) })
        rest(convId, conversation, session)
        // without a sign-in it can do nothing: the next one starts with the sign-in as it is by then
        if (ended?.type === "turn" && SIGN_IN_ERRORS.has(ended.reason)) end(convId, conversation, session, "could not go on without a sign-in")
      }
    } catch (e) {
      say({ type: "error", convId, message: e instanceof Error ? e.message : String(e) })
    } finally {
      // once more now that it has gone: on its way out Claude Code still wrote to the file
      keep(conversation.state.sessionId)
      // Claude Code has gone. What was said stays; the next message starts another, going on with the same session —
      // unless one has been started already, whose conversation this one's going leaves as it is
      if (conversation.session === session) {
        conversation.session = null
        restless(conversation)
        withdrawAsks(conversation)
        // what it did not take is not the next one's to take
        conversation.notes = []
        conversation.turn = newTurn()
        conversation.state = { ...conversation.state, status: "idle", live: null }
        say({ type: "snapshot", ...snapshot(convId, conversation) })
      }
    }
  }

  return {
    /** Begin a conversation under the page's id for it — or open it, if there is one already. */
    async start(convId: string): Promise<Snapshot> {
      if (!find(convId)) {
        // at the choice set in the settings, or the one made last — of a model offered, as far as that is known
        const choice = startingChoice(settings?.get() ?? { lastChoice: null, newConversationChoice: null }, lastModels)
        records.create(convId, choice.model, choice.effort)
        conversations.set(convId, hold(emptyConversation, true, choice, null))
      }
      const conversation = find(convId)!
      await readBack(convId, conversation)
      return snapshot(convId, conversation)
    },
    /** A conversation as it stands; one from before this run is read back first. null when there is none. */
    async open(convId: string): Promise<Snapshot | null> {
      const conversation = find(convId)
      if (!conversation) return null
      await readBack(convId, conversation)
      return snapshot(convId, conversation)
    },
    /** The conversations something was said in, the one used last first. */
    list: () => records.list(),
    /** The models Claude Code offers, asked of the conversation's while it runs, and as any last said otherwise — or,
     *  none having said, of a Claude Code started for that alone (askModels; nothing is spent), once. Asked for no
     *  conversation (the settings), as any last said. */
    async models(convId?: string): Promise<ModelChoice[] | null> {
      const session = convId === undefined ? null : conversations.get(convId)?.session
      if (session) {
        try {
          lastModels = (await session.models()) ?? lastModels
        } catch (e) {
          console.error(`The models of conversation ${convId} could not be asked:`, e instanceof Error ? e.message : String(e))
        }
      }
      if (lastModels) return lastModels
      cataloguing ??= askModels()
        .catch((e: unknown) => {
          console.error("The models could not be asked:", e instanceof Error ? e.message : String(e))
          return null
        })
        .finally(() => { cataloguing = null })
      const asked = await cataloguing
      lastModels ??= asked
      return lastModels
    },
    /** Run the conversation's Claude at this model and effort from now on: kept, so that a Claude Code started for it
     *  later is, and said to the one running now, if one is. A model not offered is refused (when what is offered is
     *  known); an effort the model cannot run at is the nearest it can (fitEffort). Every page hears the choice. It is
     *  the translator's, made last: kept in the settings too, for the next new conversation. */
    async choose(convId: string, choice: Choice): Promise<void> {
      const conversation = find(convId)
      if (!conversation) throw new Error(`no conversation ${convId}`)
      const offered = lastModels?.find((m) => m.value === choice.model)
      if (lastModels && !offered) throw new Error(`${choice.model} is not a model Claude Code offers`)
      const effort = fitEffort(offered?.efforts ?? [], choice.effort)
      conversation.choice = { model: choice.model, effort }
      record(convId, "The conversation's model", () => records.choose(convId, choice.model, effort))
      if (settings) record(convId, "The model chosen last", () => settings.save({ lastChoice: { model: choice.model, effort } }))
      if (conversation.session) {
        try {
          await conversation.session.choose(choice.model, effort)
        } catch (e) {
          // kept all the same: the next Claude Code started for it is run so
          console.error(`The model of conversation ${convId} could not be changed in its running Claude Code:`, e instanceof Error ? e.message : String(e))
        }
      }
      say({ type: "snapshot", ...snapshot(convId, conversation) })
    },
    /** How much the conversation's context and the plan's limits are used, asked of its Claude Code while it runs. The
     *  plan's limits are the account's: as last said by any, so they can be shown while none runs. Never started to
     *  be asked; what cannot be answered is none. */
    async usage(convId: string): Promise<{ context: ContextUsage | null; plan: PlanUsage | null }> {
      const session = conversations.get(convId)?.session ?? null
      const asked = async <T,>(ask: (session: Session) => Promise<T | null>, what: string): Promise<T | null> => {
        if (!session) return null
        try {
          return await ask(session)
        } catch (e) {
          console.error(`${what} of conversation ${convId} could not be asked:`, e instanceof Error ? e.message : String(e))
          return null
        }
      }
      const context = await asked((s) => s.contextUsage(), "How much of the context is used")
      const said = await asked((s) => s.planUsage(), "How much of the plan is used")
      if (said?.scoped) lastScoped = said.scoped
      // each model's week never said: asked once of a Claude Code started for it (nothing is spent)
      if (said && !said.scoped && !lastScoped) {
        planning ??= askPlan()
          .catch((e: unknown) => {
            console.error("Each model's week of the plan could not be asked:", e instanceof Error ? e.message : String(e))
            return null
          })
          .finally(() => { planning = null })
        lastScoped = (await planning)?.scoped ?? lastScoped
      }
      const plan = said && planOf(said, lastScoped)
      if (plan) lastPlan = plan
      return { context, plan: plan ?? lastPlan }
    },
    /** Say something to Claude, with a note of where in the book the translator is, if the page said. Claude Code is
     *  started if it is not running — going on with the conversation's session, if it had one. `uuid`: the message's
     *  own, as the page made it — Claude Code says it back under it, and the page knows its words by it. */
    async send(convId: string, text: string, place: Place | null = null, uuid?: string): Promise<void> {
      const conversation = find(convId)
      if (!conversation) throw new Error(`no conversation ${convId}`)
      restless(conversation)
      // its idle Claude Code being ended: said to the next one, not lost in the one going
      if (conversation.ending) await conversation.ending
      // what was said before comes first: what Claude Code says now is folded onto it
      await readBack(convId, conversation)
      if (!conversation.session) {
        const kept = records.conversation(convId)
        // named from how it begins, and every page told: the panel's header says it
        if (kept && kept.title === null) {
          conversation.title = titleOf(text)
          record(convId, "The conversation's name", () => records.setTitle(convId, conversation.title!))
          say({ type: "titled", convId, title: conversation.title })
        }
        // the translator's principles as the book keeps them now: a new conversation is begun with them; one gone on
        // with keeps those it was begun with (Claude Code's own rule, docs/settings.md §2.3)
        const session = openSession({
          cwd: agentDir, book, writer, model: conversation.choice.model, effort: conversation.choice.effort, principles: book.principles() ?? TRANSLATOR_PRINCIPLES, resume: conversation.state.sessionId ?? undefined,
          ask: asking(convId, conversation),
          wrote: (segmentId, before, version) => wrote(conversation, segmentId, before, version),
          // the model as it is when the write is made: one chosen meanwhile, or one answering in a declined one's place
          by: () => ({ conversationId: convId, model: conversation.choice.model }),
          queued: (toolUseId) => conversation.queued.delete(toolUseId),
          sent: (tool, toolUseId, text) => egress({ convId, kind: "tool", tool, toolUseId, text }),
          stop: (signal) => checkTurn(conversation, signal),
          context: (prompt) => noteFor(convId, conversation, prompt),
        })
        conversation.session = session
        conversation.following = follow(convId, session)
      }
      // recorded before it goes: if it cannot be, it does not go
      egress({ convId, kind: "message", text })
      // the note waits for Claude Code to take the message; what the book does not bear out is left out of it
      const note = place && describePlace(book, place)
      if (note) conversation.notes.push({ text, note })
      conversation.session.send(text, uuid)
    },
    /** The translator's answer to a write Claude asked to make. False when no such write is waiting (answered
     *  already, or withdrawn). */
    answer(convId: string, toolUseId: string, decision: "allow" | "deny"): boolean {
      const waiting = conversations.get(convId)?.asks.get(toolUseId)
      if (!waiting) return false
      waiting.settle(decision)
      return true
    },
    /** Set the conversation's mode (docs/proposals.md §3), from its next write on: one waiting already is still the
     *  translator's to answer. Every page is told. */
    mode(convId: string, mode: Mode): void {
      const conversation = find(convId)
      if (!conversation) throw new Error(`no conversation ${convId}`)
      conversation.mode = mode
      say({ type: "snapshot", ...snapshot(convId, conversation) })
    },
    /** Stop the turn under way. The conversation stays; a write still waiting to be allowed is withdrawn. */
    async stop(convId: string): Promise<void> {
      const conversation = conversations.get(convId)
      if (!conversation) return
      withdrawAsks(conversation)
      await conversation.session?.interrupt()
    },
    /** Hear of everything from now on. Returns what stops the hearing. */
    watch(heard: (event: HostEvent) => void): () => void {
      watchers.add(heard)
      return () => watchers.delete(heard)
    },
    /** End every Claude Code, and wait for each to have gone: on its way out it still writes to its file. */
    async close(): Promise<void> {
      for (const conversation of conversations.values()) {
        restless(conversation)
        withdrawAsks(conversation)
      }
      await Promise.all([...conversations.values()].map((c) => c.ending ?? c.session?.close()))
    },
  }
}
