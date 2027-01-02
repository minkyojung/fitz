// The real server for the browser tests: started as the shell starts it (settings over the IPC channel), serving
// the built page and a copy of the book made for this run. Tests that edit change that copy; every test compares
// the page with the same copy, read by plain SQL.
import { spawn } from "node:child_process"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"

import { test as base, expect } from "@playwright/test"

import type { Theme } from "../shared/protocol.ts"
import { ToShell, type ShellSays } from "../shared/shellChannel.ts"
import { fixtureBook } from "../server/agent/fixture-book.ts"
import { NOTHING_SET } from "../server/settings.ts"
import { PAGES, REAL_BOOK, bookCopy } from "../server/testing.ts"

const ROOT = resolve(import.meta.dirname, "..")
const CLIENT = join(ROOT, "app/dist")
const TOKEN = "e".repeat(48)

interface WorkerFixtures {
  /** A recording that answers in place of Claude Code (server/agent/fixtures); none, and the server would start the real one. */
  recording: string | undefined
  /** Serve the small invented book the recordings of writes were made on (server/agent/fixture-book.ts), not the copy
   *  of the real one: a recorded write names its paragraphs and their versions. */
  inventedBook: boolean
  /** With a recording: whether Claude Code is taken to be signed in; Sign in makes it so (nothing is opened). */
  claudeSignedIn: boolean
  /** The window's theme the server is started with, as the shell would; this harness then says back each theme the
   *  page asks for, as the shell does. null: no shell, as when the server is run alone — no theme can be chosen. */
  shellTheme: Theme | null
  /** Say, as the shell, that the theme is now this (chosen in its menu). */
  shellSays: (theme: Theme) => void
  /** What the shell was asked after the start, in order: themes, and places to show in Finder. */
  shellAsked: ToShell[]
  /** The server's address, and the address the shell would open: it carries the token once. */
  server: { origin: string; door: string; sql: DatabaseSync; sayTheme: (theme: Theme) => void; asked: ToShell[] }
  door: string
  /** The book the server serves, for counting what the page should show. */
  sql: DatabaseSync
  /** A request to the server from outside the page: another writer, as far as the page knows. */
  api: (name: string, params: unknown) => Promise<{ status: number; body: any }>
}
interface TestFixtures {
  /** What the browser complained of. A test that causes failures on purpose empties it before it ends. */
  complaints: string[]
  /** The window's state, as on a first launch: the server keeps where the last test left the window (server/settings.ts),
   *  and the workers' tests share a server. */
  freshSettings: void
}

/** Said first in a test that is of the translator's book itself — its scan, its notes, its length: without that book
 *  the tests run on the demo book (server/testing.ts), and this one is skipped, saying so. */
export const ofTheRealBook = () => base.skip(!REAL_BOOK, "of the translator's book, which is not here (dev-data/test/book.db, scripts/test-book.sh)")

export const test = base.extend<TestFixtures, WorkerFixtures>({
  recording: [undefined, { option: true, scope: "worker" }],
  inventedBook: [false, { option: true, scope: "worker" }],
  claudeSignedIn: [true, { option: true, scope: "worker" }],
  shellTheme: ["system", { option: true, scope: "worker" }],
  server: [async ({ recording, inventedBook, claudeSignedIn, shellTheme }, use) => {
    if (!existsSync(join(CLIENT, "index.html"))) throw new Error(`no built page at ${CLIENT} — build it with: pnpm --dir app build`)
    // a copy of its own, as the prototype left it: the server migrates it before serving, as it will a real book
    const dir = mkdtempSync(join(tmpdir(), "fitz-e2e-"))
    const book = inventedBook ? { path: await fixtureBook(join(dir, "book.db")), backupDir: join(dir, "backups") } : await bookCopy(dir, "prototype")
    const child = spawn(process.execPath, [join(ROOT, "server/main.ts")], { stdio: ["ignore", "inherit", "inherit", "ipc"] })
    const port = await new Promise<number>((done, fail) => {
      child.once("message", (m: { ready: { port: number } }) => done(m.ready.port))
      child.once("exit", (code) => fail(new Error(`the server ended with ${code} before it was ready`)))
      child.send({ start: { port: 0, token: TOKEN, dbPath: book.path, backupDir: book.backupDir, pagesDir: PAGES, agentDir: join(dir, "agent"), sessionsDir: join(dir, "sessions"), settingsPath: join(dir, "settings.json"), clientDir: CLIENT, ...(recording ? { claudeRecording: recording, claudeSignedIn } : {}), ...(shellTheme ? { theme: shellTheme } : {}) } })
    })
    const sayTheme = (theme: Theme) => child.send({ theme } satisfies ShellSays)
    // as the shell does: the theme the page asks for is applied, and said back; and what it is asked is kept, to be seen
    const asked: ToShell[] = []
    if (shellTheme) child.on("message", (m) => {
      const told = ToShell.safeParse(m)
      if (!told.success || "ready" in told.data) return
      asked.push(told.data)
      if ("theme" in told.data) sayTheme(told.data.theme)
    })
    const origin = `http://127.0.0.1:${port}`
    const sql = new DatabaseSync(book.path, { readOnly: true })
    await use({ origin, door: `${origin}/?token=${TOKEN}`, sql, sayTheme, asked })
    sql.close()
    child.kill("SIGTERM")
    await new Promise((done) => child.once("exit", done))
    rmSync(dir, { recursive: true, force: true })
  }, { scope: "worker" }],

  door: [async ({ server }, use) => use(server.door), { scope: "worker" }],
  sql: [async ({ server }, use) => use(server.sql), { scope: "worker" }],
  shellSays: [async ({ server }, use) => use(server.sayTheme), { scope: "worker" }],
  shellAsked: [async ({ server }, use) => use(server.asked), { scope: "worker" }],
  api: [async ({ server }, use) => {
    await use(async (name, params) => {
      const res = await fetch(`${server.origin}/api/${name}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(params) })
      return { status: res.status, body: await res.json() }
    })
  }, { scope: "worker" }],

  freshSettings: [async ({ api, shellTheme, shellSays }, use) => {
    const emptied = await api("saveSettings", NOTHING_SET)
    if (emptied.status !== 200) throw new Error(`the settings could not be emptied: ${JSON.stringify(emptied.body)}`)
    // and the theme as it was started with: the shell's message and the requests go by different ways, so it is
    // waited for
    if (shellTheme) {
      shellSays(shellTheme)
      const deadline = Date.now() + 5000
      while ((await api("getTheme", {})).body !== shellTheme) {
        if (Date.now() > deadline) throw new Error(`the theme was not put back to ${shellTheme}`)
        await new Promise((r) => setTimeout(r, 10))
      }
    }
    await use()
  }, { auto: true }],

  complaints: [async ({ page }, use) => {
    const complaints: string[] = []
    page.on("console", (m) => { if (m.type() === "error" || m.type() === "warning") complaints.push(`${m.type()}: ${m.text()}`) })
    page.on("pageerror", (e) => complaints.push(`page error: ${e.message}`))
    await use(complaints)
    expect(complaints, "the browser's console has no errors or warnings (a blocked resource would show here)").toEqual([])
  }, { auto: true }],
})

export { expect }
