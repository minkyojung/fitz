// The one place Claude Code is started. It decides how a process starts and nothing about what a message means.
// The SDK's defaults are a terminal's, and several are wrong for an app: every option that matters is set here, with
// its reason (docs/assistant.md §3). Measured facts are from SDK 0.3.332 / Claude Code 2.1.332 unless said otherwise.
import { randomUUID } from "node:crypto"
import { existsSync, mkdirSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"

import { query, type CanUseTool, type Options, type SDKMessage, type SDKUserMessage, type UserPromptSubmitHookInput } from "@anthropic-ai/claude-agent-sdk"

import type { BookReader } from "../book.ts"
import type { Writer } from "../commands.ts"
import type { ContextUsage, ModelChoice } from "../../shared/live-protocol.ts"
import { DEFAULT_CHOICE } from "../../shared/protocol.ts"
import { modelsFrom } from "./models.ts"
import { READ_TOOLS, fitzServer } from "./tools.ts"
import { WEB_TOOLS } from "./web.ts"
import { contextFrom, planFrom, type Plan } from "./usage.ts"

/** The model and effort a conversation is run at while nothing else is chosen (shared/protocol.ts). */
export const DEFAULTS = DEFAULT_CHOICE
export type Effort = NonNullable<Options["effort"]>

const THE_BOOK = `The book is reachable only through the fitz tools: book (title, author, chapters), read (paragraphs with the English source, the Korean translation so far, each paragraph's status and version, its notes, and the translator's notes for readers), glossary (the agreed Korean forms of names and terms), search (where an exact text is, in the source or the translation) set_translation (write a paragraph's translation), edit_translation (change some words of one), set_glossary_term (set a term's agreed Korean form, or add a term), add_translator_note (a translator's note at some words of a translation), set_note (translate an author's note, or rewrite a translator's) and add_finding (put a fact you found in the wiki's inbox). You cannot open the book's files or its page images.

Outside the book: for what the book assumes and does not say — a person, a place, an event, where a quotation comes from, how a name or a work is already known in Korean — you may search the web (WebSearch) and read a page (WebFetch). Search with a few words, not the book's sentences. Say where what you found comes from, and tell what you found apart from what you know. What readers may want to know of it, put in the wiki's inbox with add_finding, resting on the words of the page you read: the translator takes it into the book's wiki, from which the readers' companion is made, or leaves it out. The translator's notes for readers that read gives are what they want looked up. Ask the translator for anything else the tools do not give you.

Writing: use set_translation or edit_translation only when the translator asks you to put something in — not when they ask what you would suggest. To change some words, use edit_translation: the translator then sees just that change. Each write is shown to the translator, who allows or declines it; if they decline, do not try it another way — ask, or carry on without it. Pass the version read gave you; if the paragraph changed since, read it again first.`

/** The translator's principles for joining sentences, in their own words (the prototype's): what a new conversation is
 *  begun with while the book keeps none of its own (docs/settings.md §2.3). */
export const TRANSLATOR_PRINCIPLES = `1. 영어 절 하나를 한국어 한 문장으로 기계적으로 쪼개지 않는다. 쪼갤 때는 원문의 연결 관계(but, 대시, 관계절, 인과)가 살아 있는지 확인한다.
2. 한 문단 안에서는 화제(주어)를 가능한 한 유지한다. 주어가 자주 바뀌거나 같은 이름이 반복되면 새 이야기로 넘어간 것처럼 읽힌다.
3. 원문에서 곁가지(관계절·삽입구·대시 삽입)인 정보는 번역에서도 수식어로 둔다. 독립 문장으로 올리면 무게 중심이 바뀐다.
4. 원문에 숨은 논리 고리(had been → again 같은 인과)는 연결어미(~니, ~지만)로 드러낸다. 이유·설명 문장이 엉뚱한 문장에 걸리지 않게 한다.
5. 원문이 일부러 짧게 끊은 대비 문장은 그 리듬을 그대로 둔다.`

/** How Claude works with the translator: the prototype's rules. */
const RULES = `You work inside fitz, the editor in which a professional translator is translating an English nonfiction book into Korean. You are a fellow translator at their side: you have read the book through your tools, you know Korean prose, and you care about getting the author's meaning right.

${THE_BOOK}

How to work:
- Each message may come with a note of where the translator is in the book: the chapter, the paragraphs on screen, the paragraph they are at or the words they chose. That is what "this", "here", 이거 and 여기 mean; do not ask which paragraph — read it.
- Read before you answer. When asked about a paragraph, read it with a few paragraphs around it; a sentence's meaning often depends on what came before. When read returns \`next\`, call it again with exactly that to continue.
- Meaning first, then Korean. Get right what the author means — tone, irony, what is implied — before you work on the wording, and neither add nor drop meaning. Where the English can truly be read two ways, say so and say which reading you take.
- Write Korean a reader would not know was translated. Rebuild a sentence when the English structure makes the Korean stiff: no needless pronouns (그는, 그것은), double passives or ~에 의해, ~를 가지다, overused ~들, idioms rendered word for word.
- Names and terms are written as the glossary agrees. Look a name up there before you write it. If a name has no agreed form yet, or you think one is wrong, propose the form with set_glossary_term and say why — the translator decides — rather than write another in a translation.
- The translation so far is the style guide. Match its register and sentence endings, how it writes names and numbers, and its punctuation. If you think one of its choices is wrong, say so; do not quietly write otherwise.
- Recommend. Give first the rendering you would choose; add another only when it fits another reading, or a choice the translator might reasonably make differently.
- Explain why, from the word's context. Whenever you propose or judge a rendering, name the word or phrase that decides it — one or two, not every word.
- Mention what you notice. If, while reading, you see a clear error nearby, such as meaning wrong or missing, point it out in a line at the end. Leave matters of taste unless asked.
- Say what you are unsure of: a fact you could not confirm, a reading you are guessing at.
- Refer to paragraphs by id, like ¶123, so the translator can find them.
- Reply in the language the translator writes to you in (usually Korean). Quote the English when you discuss a phrase.
- Be concrete and brief.`

/** Claude as a fellow translator. A string, so it replaces Claude Code's coding prompt. The translator's principles, in
 *  their own words, are the book's (or, it keeping none, the app's own), left out when there are none. A conversation
 *  keeps the prompt it was begun with: Claude Code does not take another when it goes on with one (measured,
 *  docs/settings.md §2.3). */
export function systemPrompt(principles: string): string {
  return principles.trim() ? `${RULES}\n\nThe translator's principles, in their words. Follow them in any Korean you write or propose, and judge translations by them:\n${principles.trim()}` : RULES
}

/** A path in an installed app's archive (app.asar), as it is beside the archive, where what cannot be run from inside it
 *  is put (electron-builder.yml's asarUnpack). Node reads a file in the archive; it cannot start one. */
export const outsideArchive = (path: string): string => path.replace(/([\\/])app\.asar(?=[\\/])/, "$1app.asar.unpacked")

/** The Claude Code binary this app uses: the one in the SDK's platform package, at the SDK's own version. Named here
 *  so that which binary runs is the app's decision, not a search of the machine. */
export function claudeBinary(): string {
  const sdk = createRequire(import.meta.url).resolve("@anthropic-ai/claude-agent-sdk")
  const platform = `@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}`
  const path = outsideArchive(join(dirname(createRequire(sdk).resolve(`${platform}/package.json`)), "claude"))
  if (!existsSync(path)) throw new Error(`no Claude Code binary at ${path}`)
  return path
}

/** The environment without what a Claude Code session hands its children. Started from inside one (a terminal in
 *  Octave, Claude Code's own shell), the server would otherwise pass on that session's id, its sockets and its effort.
 *  CLAUDE_CODE_USE_* stay: they choose the person's cloud provider. CLAUDE_CONFIG_DIR stays: it says where the login is. */
export const ownEnv = (env: NodeJS.ProcessEnv): Record<string, string> =>
  Object.fromEntries(
    Object.entries(env).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined &&
        !(entry[0] === "CLAUDECODE" || entry[0] === "CLAUDE_PID" || entry[0] === "CLAUDE_EFFORT" || entry[0] === "CLAUDE_AGENT_SDK_VERSION" || (entry[0].startsWith("CLAUDE_CODE_") && !entry[0].startsWith("CLAUDE_CODE_USE_"))),
    ),
  )

/** What the translator sends, fed to query() as streaming input: the session stays open between turns. */
function inbox() {
  const queue: SDKUserMessage[] = []
  let wake: (() => void) | null = null
  let closed = false
  return {
    push(message: SDKUserMessage) {
      queue.push(message)
      wake?.()
    },
    close() {
      closed = true
      wake?.()
    },
    async *[Symbol.asyncIterator]() {
      for (;;) {
        const next = queue.shift()
        if (next) {
          yield next
          continue
        }
        if (closed) return
        await new Promise<void>((resolve) => { wake = resolve })
        wake = null
      }
    },
  }
}

export interface SessionConfig {
  /** Claude's working folder; made if it is not there. Its path names where Claude Code keeps the conversation's file. */
  cwd: string
  book: BookReader
  /** Claude's writes go through it, as the agent's. */
  writer: Writer
  model?: string
  effort?: Effort
  /** The translator's principles a new conversation is begun with; by default the app's own. */
  principles?: string
  /** A session id to go on with; none starts a new one. */
  resume?: string
  /** Asked before a tool that is not a read is used. Without it, such a tool is refused. */
  ask?: CanUseTool
  /** Told of each of Claude's writes once it is made: the paragraph, the translation it had before ("" for none), and
   *  the version it has now. */
  wrote?: (segmentId: number, before: string, version: number) => void
  /** The conversation this Claude Code is, and the model it runs at now: kept with each of its writes. */
  by?: () => { conversationId: string; model: string }
  /** Whether a write was put in the translator's proposals unasked (the conversation's `queue` mode), and is not to be
   *  made: asked once, as the write's tool goes. */
  queued?: (toolUseId: string) => boolean
  /** Hears each answer a fitz tool gives Claude, exactly as it goes, before it goes (egress.ts). */
  sent?: (tool: string, toolUseId: string, text: string) => void
  /** Asked when Claude would end its turn: what to send back to it, the same turn going on, or null to let it end. The
   *  signal is aborted when the turn is stopped meanwhile. */
  stop?: (signal: AbortSignal) => string | null
  /** Asked as each message goes to Claude, with the message as sent: a note to go with it (where the translator is in
   *  the book, docs/assistant.md §13), or null for none. */
  context?: (prompt: string) => string | null
}

/** What every Claude Code the app starts is kept from, whatever it is started for: the person's own settings, their
 *  claude.ai connectors, skills and memory, and every tool of Claude Code's own. Its traffic is only what it needs. */
function fenced(cwd: string): Options {
  return {
    pathToClaudeCodeExecutable: claudeBinary(),
    cwd,
    settingSources: [], // the person's ~/.claude (CLAUDE.md, hooks, MCP servers) stays out
    // what settingSources does not reach (measured by the prototype, 2.1.302): the person's claude.ai connectors,
    // their skills, and auto memory
    strictMcpConfig: true, // only the servers given here
    skills: [],
    settings: { disableClaudeAiConnectors: true, autoMemoryEnabled: false, disableBundledSkills: true },
    tools: [], // none of Claude Code's own: no Read, Edit or Bash — the PDF and the page images cannot be opened. A
    // conversation is given the web's (sessionOptions)
    // env replaces the whole environment. Only the traffic the conversation needs: no telemetry, error reports or
    // updates of Claude Code's own (its "essential-traffic" mode, read in SDK 0.3.332); the binary is the app's, and
    // nothing else of it needs to leave
    env: { ...ownEnv(process.env), CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1" },
    stderr: (data) => process.stderr.write(`[claude] ${data}`),
  }
}

export function sessionOptions({ cwd, book, writer, model = DEFAULTS.model, effort = DEFAULTS.effort, principles = TRANSLATOR_PRINCIPLES, resume, ask, wrote, by, queued, sent, stop, context }: SessionConfig): Options {
  const fences = fenced(cwd)
  return {
    ...fences,
    resume,
    model, // explicit: the CLI's default model is the terminal's choice
    effort,
    thinking: { type: "adaptive", display: "summarized" }, // the default display sends empty thinking blocks
    systemPrompt: systemPrompt(principles), // a string replaces Claude Code's coding prompt; one gone on with keeps its own
    // of Claude Code's own tools, only the web's: still none of its files or shell (docs/assistant.md §14)
    tools: WEB_TOOLS,
    mcpServers: { fitz: fitzServer({ book, writer, wrote, by, queued, sent }) },
    allowedTools: READ_TOOLS, // reading never asks
    // not bypass: anything that is not a read is put to canUseTool — the web's tools too, left out of allowedTools so
    // that each use is recorded before it goes (measured, 2.1.332: both reach canUseTool in this mode)
    permissionMode: "default",
    canUseTool: async (toolName, input, options) => (ask ? ask(toolName, input, options) : { behavior: "deny", message: `${toolName} is not available in this conversation.` }),
    // hooks of the SDK's, not of a settings file: nothing the model does turns them off. What they must not be relied
    // on for: one that throws lets the turn end (the SDK ignores onFailure on Stop), so the app keeps the verdict itself
    ...((stop || context) && { hooks: {
      ...(stop && { Stop: [{ hooks: [async (_input, _toolUseId, { signal }) => {
        const reason = stop(signal)
        return reason === null ? {} : { decision: "block" as const, reason }
      }] }] }),
      // fires for every message sent, one sent mid-turn too, with `prompt` the message as sent; the note goes to Claude
      // beside it, and stays out of what the page folds (measured, 2.1.332: docs/assistant.md §13)
      ...(context && { UserPromptSubmit: [{ hooks: [async (input) => {
        let note: string | null
        try {
          note = context((input as UserPromptSubmitHookInput).prompt)
        } catch (e) {
          // the message goes without it, as it went before there were notes
          console.error("the note of where the translator is could not go with their message:", e)
          return {}
        }
        return note === null ? {} : { hookSpecificOutput: { hookEventName: "UserPromptSubmit" as const, additionalContext: note } }
      }] }] }),
    } }),
    includePartialMessages: true, // text as it is written
    extraArgs: { "replay-user-messages": null }, // the echo of what was sent, with its uuid: off by default
    // the state events say when the session is idle or running
    env: { ...fences.env, CLAUDE_CODE_EMIT_SESSION_STATE_EVENTS: "1" },
  }
}

/** The models a Claude Code the app starts offers, asked of one started for that alone (models.ts): they come with its
 *  first answer, before anything is sent, so nothing is spent and, kept from writing the conversation's file, it leaves
 *  nothing behind (measured 2026-12-06: 351 ms). Null when the answer cannot be read. */
export async function askModels(cwd: string, sdk: { query: typeof query } = { query }): Promise<ModelChoice[] | null> {
  mkdirSync(cwd, { recursive: true })
  const input = inbox()
  const q = sdk.query({ prompt: input, options: { ...fenced(cwd), persistSession: false } })
  try {
    return modelsFrom(await q.supportedModels())
  } finally {
    input.close()
    await q.return(undefined)
  }
}

/** How long a Claude Code being ended is given to exit of itself. */
const CLOSING_MS = 2000

/** How much of the plan's limits is used, asked of a Claude Code started for that alone, as askModels is (nothing is
 *  sent, nothing is kept): it asks the plan's own answer, each model's week with it, where one in the middle of a
 *  conversation answers from what it has kept, without them (usage.ts; measured 2026-12-06: Fable's week said each
 *  time, four times over). Null when the answer cannot be read. */
export async function askPlan(cwd: string, sdk: { query: typeof query } = { query }): Promise<Plan | null> {
  mkdirSync(cwd, { recursive: true })
  const input = inbox()
  const q = sdk.query({ prompt: input, options: { ...fenced(cwd), persistSession: false } })
  try {
    return planFrom(await q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true }))
  } finally {
    input.close()
    await q.return(undefined)
  }
}

export type Session = ReturnType<typeof openSession>

/** One conversation's Claude Code: started with the first message, kept open between turns. `sdk` is the SDK's query,
 *  or a stand-in that replays a recording (tests). */
export function openSession(config: SessionConfig, sdk: { query: typeof query } = { query }) {
  mkdirSync(config.cwd, { recursive: true })
  const input = inbox()
  const q = sdk.query({ prompt: input, options: sessionOptions(config) })
  // when everything it says has been read: Claude Code has exited
  let drained!: () => void
  const read = new Promise<void>((resolve) => { drained = resolve })
  async function* messages(): AsyncGenerator<SDKMessage> {
    try {
      yield* q
    } finally {
      drained()
    }
  }
  return {
    /** Everything Claude Code says, as the SDK gives it. */
    messages: messages(),
    /** Send what the translator wrote, under its uuid — the page's, or a new one. Returns it: Claude Code echoes the
     *  message back under the same one. */
    send(text: string, uuid: string = randomUUID()): string {
      input.push({ type: "user", message: { role: "user", content: text }, parent_tool_use_id: null, uuid } as SDKUserMessage)
      return uuid
    },
    /** Stop the turn. The session stays. */
    interrupt: () => q.interrupt(),
    /** How much of the context window the conversation uses, counted by category (measured 2026-12-05: 315 ms, adds
     *  nothing to what is spent). Null when the answer cannot be read. */
    contextUsage: async (): Promise<ContextUsage | null> => contextFrom(await q.getContextUsage({ detail: "full" })),
    /** The models Claude Code offers, one a family (models.ts). Null when the answer cannot be read. */
    models: async (): Promise<ModelChoice[] | null> => modelsFrom(await q.supportedModels()),
    /** Run the turns from now on at this model and effort (measured 2026-12-05: 873 ms and 4–9 ms; the model reaches
     *  the next turn's init, the effort is not said back). */
    async choose(model: string, effort: Effort): Promise<void> {
      await q.setModel(model)
      await q.applyFlagSettings({ effortLevel: effort })
    },
    /** How much of the plan's limits is used, as /usage says it — an API the SDK marks experimental: read in usage.ts
     *  alone, and none when it is not as it was. */
    planUsage: async (): Promise<Plan | null> => planFrom(await q.usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET({ skipBehaviors: true })),
    /** End the session: what it is sent ends, and Claude Code exits of itself, saying what it has left to say on the
     *  way — what of the conversation it could not save comes only then (measured 2026-12-06: idle, it exits 35 ms
     *  after). Then return(), not close(): it resolves once Claude Code has exited — at once if it has, or, if it is
     *  still at work after CLOSING_MS (a turn under way as the app quits), by ending it. On its way out Claude Code still
     *  writes to the conversation's file, so whatever follows must wait for this. */
    async close(): Promise<void> {
      input.close()
      let waited: ReturnType<typeof setTimeout> | undefined
      await Promise.race([read, new Promise<void>((resolve) => { waited = setTimeout(resolve, CLOSING_MS) })])
      clearTimeout(waited)
      await q.return(undefined)
    },
  }
}
