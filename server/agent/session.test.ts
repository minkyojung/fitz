// How a Claude Code is started: the options that decide what it may do. No process is started here.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, test } from "node:test"

import type { HookCallback, HookInput, Options, query } from "@anthropic-ai/claude-agent-sdk"

import { WRITE_TOOLS } from "../../shared/live-protocol.ts"
import { openBook, type BookReader } from "../book.ts"
import { openWriter, type Writer } from "../commands.ts"
import { fixtureBook } from "./fixture-book.ts"
import { TRANSLATOR_PRINCIPLES, askModels, askPlan, openSession, outsideArchive, sessionOptions, systemPrompt, type SessionConfig } from "./session.ts"

describe("the options a Claude Code is started with", () => {
  let dir: string
  let book: BookReader
  let writer: Writer
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "fitz-session-"))
    const path = await fixtureBook(join(dir, "book.db"))
    book = openBook(path)
    writer = openWriter(path)
  })
  after(() => {
    book?.close()
    writer?.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const options = (more: Partial<SessionConfig> = {}) => sessionOptions({ cwd: dir, book, writer, ...more })
  /** The one Stop hook, called as Claude Code calls it. */
  const stopHook = (more: Partial<SessionConfig>, signal = new AbortController().signal) => {
    const matchers = options(more).hooks?.Stop ?? []
    assert.equal(matchers.length, 1)
    assert.equal(matchers[0]!.hooks.length, 1)
    const hook: HookCallback = matchers[0]!.hooks[0]!
    return hook({ hook_event_name: "Stop", stop_hook_active: false } as HookInput, undefined, { signal })
  }

  test("nothing of Claude Code's own but the web's, and nothing of the person's: the fitz tools, and every write is asked about", async () => {
    const o = options()
    assert.deepEqual([o.tools, o.settingSources, o.skills, o.strictMcpConfig, o.permissionMode], [["WebSearch", "WebFetch"], [], [], true, "default"])
    // the web's tools are not allowed beforehand: each use reaches canUseTool, where it is recorded before it goes
    assert.ok(["WebSearch", "WebFetch"].every((name) => !o.allowedTools?.includes(name)))
    assert.deepEqual(Object.keys(o.mcpServers ?? {}), ["fitz"])
    // nor what settingSources does not reach: their claude.ai connectors, auto memory, the bundled skills
    assert.deepEqual(o.settings, { disableClaudeAiConnectors: true, autoMemoryEnabled: false, disableBundledSkills: true })
    // and of Claude Code's own traffic only what the conversation needs
    assert.equal(o.env?.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC, "1")
    assert.ok(WRITE_TOOLS.every((name) => !o.allowedTools?.includes(name)), "a write is never allowed beforehand")
    const answer = await o.canUseTool!(WRITE_TOOLS[0]!, {}, { signal: new AbortController().signal, toolUseID: "t", requestId: "r" })
    assert.equal(answer?.behavior, "deny", "with nobody to ask, it is refused")
  })

  test("the system prompt: the app's rules, then the translator's principles — the app's own unless others are given, none when they are empty", () => {
    const header = "The translator's principles, in their words."
    const standard = options().systemPrompt
    assert.equal(typeof standard, "string")
    assert.ok(String(standard).startsWith("You work inside fitz"))
    assert.ok(String(standard).endsWith(`${header} Follow them in any Korean you write or propose, and judge translations by them:\n${TRANSLATOR_PRINCIPLES}`))
    const own = "1. 존댓말로 옮긴다."
    assert.equal(options({ principles: own }).systemPrompt, systemPrompt(own))
    assert.ok(String(systemPrompt(own)).endsWith(`by them:\n${own}`))
    // what is only blank is none: the rules alone, no header with nothing under it
    for (const none of ["", "  \n "]) {
      const rules = systemPrompt(none)
      assert.ok(!rules.includes(header))
      assert.ok(String(standard).startsWith(rules))
    }
  })

  test("a turn that would end is put to the app: what it says goes back to Claude, or nothing and the turn ends", async () => {
    assert.deepEqual(await stopHook({ stop: () => "¶3: …" }), { decision: "block", reason: "¶3: …" })
    assert.deepEqual(await stopHook({ stop: () => null }), {})
    // the signal Claude Code gives is the app's to look at: the translator may have stopped the turn
    const stopped = AbortSignal.abort()
    let given: AbortSignal | null = null
    await stopHook({ stop: (signal) => { given = signal; return null } }, stopped)
    assert.equal(given, stopped)
  })

  test("with nobody to put it to, there is no hook: a turn ends as it would", () => {
    assert.equal(options().hooks, undefined)
  })

  /** The one UserPromptSubmit hook, called as Claude Code calls it with what was sent. */
  const promptHook = (more: Partial<SessionConfig>, prompt: string) => {
    const matchers = options(more).hooks?.UserPromptSubmit ?? []
    assert.equal(matchers.length, 1)
    assert.equal(matchers[0]!.hooks.length, 1)
    return matchers[0]!.hooks[0]!({ hook_event_name: "UserPromptSubmit", prompt } as HookInput, undefined, { signal: new AbortController().signal })
  }

  test("a message going to Claude is put to the app: the note it gives goes with it, or nothing", async () => {
    const asked: string[] = []
    const context = (prompt: string) => {
      asked.push(prompt)
      return prompt === "이거 번역해 줘" ? "The translator is at ¶3." : null
    }
    assert.deepEqual(await promptHook({ context }, "이거 번역해 줘"), { hookSpecificOutput: { hookEventName: "UserPromptSubmit", additionalContext: "The translator is at ¶3." } })
    assert.deepEqual(await promptHook({ context }, "고마워"), {})
    assert.deepEqual(asked, ["이거 번역해 줘", "고마워"])
  })

  test("a note that cannot be given is left out: the message goes on without it", async () => {
    assert.deepEqual(await promptHook({ context: () => { throw new Error("not recorded") } }, "이거"), {})
  })

  test("both hooks, side by side, when the app gives both", () => {
    const { hooks } = options({ stop: () => null, context: () => null })
    assert.deepEqual(Object.keys(hooks ?? {}).sort(), ["Stop", "UserPromptSubmit"])
    assert.deepEqual(Object.keys(options({ context: () => null }).hooks ?? {}), ["UserPromptSubmit"])
  })

  test("the models are asked of a Claude Code fenced as a conversation's, that keeps nothing, sent nothing, and ended", async () => {
    let started: { options: Options; prompt: AsyncIterable<unknown> } | null = null
    let ended = false
    const sdk = {
      query: ((args: { prompt: AsyncIterable<unknown>; options: Options }) => {
        started = args
        return {
          supportedModels: async () => [{ value: "default", resolvedModel: "claude-opus-5-5", displayName: "Default", description: "" }, { value: "opus", resolvedModel: "claude-opus-5-5", displayName: "Opus", description: "", supportedEffortLevels: ["low", "max"] }],
          return: async () => { ended = true; return { done: true, value: undefined } },
        }
      }) as unknown as typeof query,
    }
    assert.deepEqual(await askModels(dir, sdk), [{ value: "claude-opus-5-5", name: "Opus 5.5", efforts: ["low", "max"] }])
    const { options: o, prompt } = started!
    assert.deepEqual([o.cwd, o.tools, o.settingSources, o.skills, o.strictMcpConfig, o.persistSession, o.mcpServers], [dir, [], [], [], true, false, undefined])
    assert.deepEqual(o.settings, { disableClaudeAiConnectors: true, autoMemoryEnabled: false, disableBundledSkills: true })
    assert.ok(ended)
    // nothing was sent: what it was given to read had ended, empty
    const sent: unknown[] = []
    for await (const message of prompt) sent.push(message)
    assert.deepEqual(sent, [])
  })

  test("the plan's limits are asked of a Claude Code fenced as a conversation's, that keeps nothing, and ended", async () => {
    let options: Options | null = null
    let ended = false
    const sdk = {
      query: ((args: { options: Options }) => {
        options = args.options
        return {
          usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET: async () => ({ rate_limits_available: true, rate_limits: { seven_day: { utilization: 49, resets_at: null }, model_scoped: [{ display_name: "Fable", utilization: 58, resets_at: null }] } }),
          return: async () => { ended = true },
        }
      }) as unknown as typeof query,
    }
    assert.deepEqual(await askPlan(dir, sdk), { windows: [{ label: "Current week (all models)", percent: 49, resetsAt: null }], scoped: [{ label: "Current week (Fable)", percent: 58, resetsAt: null }] })
    assert.deepEqual([options!.persistSession, options!.tools, options!.settingSources], [false, [], []])
    assert.ok(ended)
  })

  test("asked and not answered, the Claude Code started to ask is still ended", async () => {
    let ended = false
    const sdk = { query: (() => ({ supportedModels: async () => { throw new Error("gone") }, return: async () => { ended = true } })) as unknown as typeof query }
    await assert.rejects(askModels(dir, sdk), /gone/)
    assert.ok(ended)
  })

  /** A Claude Code that says a last thing and exits once what it is sent ends — or one that never exits of itself. */
  const claudeCode = (exits: boolean) => {
    const seen = { returned: false }
    let stop!: () => void
    const stopped = new Promise<void>((resolve) => { stop = resolve })
    const sdk = {
      query: (({ prompt }: { prompt: AsyncIterable<unknown> }) => {
        const said = (async function* () {
          if (!exits) return await stopped
          for await (const _ of prompt) void _
          yield { type: "system", subtype: "session_writes_lost", error_code: "ENOSPC", lost: ["transcript"] }
        })()
        return { [Symbol.asyncIterator]: () => said, return: async () => { seen.returned = true; stop(); return { done: true, value: undefined } } }
      }) as unknown as typeof query,
    }
    return { sdk, seen }
  }
  const follow = async (messages: AsyncIterable<unknown>) => {
    const got: unknown[] = []
    for await (const message of messages) got.push(message)
    return got
  }

  test("ended, a Claude Code is let exit of itself, and what it says on its way out is read", async () => {
    const { sdk, seen } = claudeCode(true)
    const session = openSession({ cwd: dir, book, writer }, sdk)
    const following = follow(session.messages)
    const began = performance.now()
    await session.close()
    assert.ok(performance.now() - began < 1000, "not waited out")
    assert.deepEqual(await following, [{ type: "system", subtype: "session_writes_lost", error_code: "ENOSPC", lost: ["transcript"] }])
    assert.ok(seen.returned, "and is ended all the same")
  })

  test("ended, a Claude Code that does not exit of itself is ended after a while", async () => {
    const { sdk, seen } = claudeCode(false)
    const session = openSession({ cwd: dir, book, writer }, sdk)
    const following = follow(session.messages)
    const began = performance.now()
    await session.close()
    assert.ok(performance.now() - began >= 1900, "given its while")
    assert.ok(seen.returned)
    assert.deepEqual(await following, [])
  })
})

test("the Claude Code binary is named where it can be run: beside an installed app's archive, not in it", () => {
  assert.equal(
    outsideArchive("/Applications/fitz.app/Contents/Resources/app.asar/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude"),
    "/Applications/fitz.app/Contents/Resources/app.asar.unpacked/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude",
  )
  // in development there is no archive, and a folder that only begins with its name is not one
  for (const path of ["/repo/node_modules/@anthropic-ai/claude-agent-sdk-darwin-arm64/claude", "/x/app.asar.unpacked/claude", "/x/app.asarish/claude"]) assert.equal(outsideArchive(path), path)
})