// The stand-in for Claude Code, where it stands in for the end of a turn: what was sent back in the recording is asked
// for at the same place, so what is built on it is tested against what really happened.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, test } from "node:test"

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk"

import { openBook } from "../book.ts"
import { openWriter } from "../commands.ts"
import { checkTranslations, reasonFor } from "./checks.ts"
import { fixtureBook } from "./fixture-book.ts"
import { permission } from "./host.ts"
import type { SessionConfig } from "./session.ts"
import { recording, stubSessions } from "./stub-session.ts"
import { proposeWrite } from "./tools.ts"

describe("the stand-in for Claude Code, at the end of a turn", () => {
  let dir: string
  let n = 0
  const open: { close: () => void }[] = []
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-stub-")) })
  after(() => {
    for (const o of open) o.close()
    rmSync(dir, { recursive: true, force: true })
  })
  /** Replay a recording's first turn on the invented book, every write allowed — proposed as its card is shown, as the
   *  app does: what happened, in order. */
  const replay = async (name: string, more: (happened: string[], was: Map<number, string>, book: ReturnType<typeof openBook>) => Partial<SessionConfig>, onMessage?: (session: { interrupt: () => Promise<unknown> }, message: SDKMessage) => void) => {
    const path = await fixtureBook(join(dir, `book-${n++}.db`))
    const book = openBook(path)
    const writer = openWriter(path)
    open.push(book, writer)
    const happened: string[] = []
    const was = new Map<number, string>()
    const session = stubSessions(name).open({
      cwd: dir, book, writer,
      ask: async (tool, input, { toolUseID }) => {
        proposeWrite({ book, writer }, tool.replace("mcp__fitz__", ""), input, toolUseID)
        return permission("allow", input)
      },
      wrote: (id, text) => { happened.push(`wrote ${id}`); if (!was.has(id)) was.set(id, text) },
      ...more(happened, was, book),
    })
    session.send("¶5를 옮겨서 넣어 줘.")
    for await (const message of session.messages) {
      onMessage?.(session, message)
      if (message.type === "result") {
        happened.push("result")
        await session.close()
      }
    }
    return { happened, book }
  }
  /** The app's own checks, as the recordings were made with: sent back once if something is wrong. */
  const checking = (tries = 1): Parameters<typeof replay>[1] => (happened, was, book) => ({
    stop: () => {
      const failures = checkTranslations(book, was)
      happened.push(`stop ${failures.length}`)
      return failures.length && tries-- > 0 ? reasonFor(failures) : null
    },
  })

  test("a turn that was sent back and put right: asked after the write, and again after the fix", async () => {
    const { happened, book } = await replay("check", checking())
    assert.deepEqual(happened, ["wrote 5", "stop 1", "wrote 5", "stop 0", "result"])
    assert.ok(book.getSegments([5])[0]!.targetText!.includes("감찰관"))
  })

  test("a turn that was sent back and left as it was: asked twice, and it ends with what is wrong still so", async () => {
    const { happened, book } = await replay("leave", checking())
    assert.deepEqual(happened, ["wrote 5", "stop 1", "stop 1", "result"])
    assert.ok(book.getSegments([5])[0]!.targetText!.includes("조사원"))
  })

  test("a turn that was not sent back is asked about once, at its end — with tools or without", async () => {
    assert.deepEqual((await replay("edit", checking())).happened, ["wrote 2", "stop 0", "result"])
    assert.deepEqual((await replay("talk", checking())).happened, ["stop 0", "result"])
  })

  test("an answer other than the recording's is an error: what comes next in it would not have happened", async () => {
    await assert.rejects(replay("check", () => ({ stop: () => null })), /was sent back/)
    await assert.rejects(replay("edit", () => ({ stop: () => "고쳐라" })), /was not sent back/)
  })

  test("a turn the translator stopped is not asked about; nor is any, when nobody asks to be", async () => {
    assert.deepEqual((await replay("stop", checking())).happened, ["result"], "stopped when it was recorded")
    const { happened } = await replay("talk", checking(), (session, message) => { if (message.type === "assistant") void session.interrupt() })
    assert.deepEqual(happened, ["result"], "stopped now")
    assert.deepEqual((await replay("check", () => ({}))).happened, ["wrote 5", "wrote 5", "result"])
  })

  test("what the app sent back is in the recordings as Claude Code gives it, not as the translator's words", () => {
    for (const name of ["check", "leave"]) {
      const said = recording(name).filter((m) => m.type === "user") as unknown as { isSynthetic?: boolean; message: { content: unknown } }[]
      const back = said.filter((m) => m.isSynthetic)
      assert.equal(back.length, 1, name)
      assert.ok(Array.isArray(back[0]!.message.content) && JSON.stringify(back[0]).includes("Stop hook feedback:"))
    }
  })
})
