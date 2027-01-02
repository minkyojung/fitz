// The server process. The shell starts it (Electron's own binary run as Node) with an IPC channel and tells it
// its settings in the first message; it opens the book, listens, and says ready with its port.
// Run by hand (no channel) it takes its settings from the environment and prints its address — for development.
//
// It stops when asked (SIGTERM, SIGINT) and when the shell goes away (the channel closes): a server must not
// outlive the app that started it.
import { randomBytes, randomUUID } from "node:crypto"
import type { AddressInfo } from "node:net"
import { homedir } from "node:os"
import { join, resolve } from "node:path"

import { z } from "zod"

import { PROTOCOL_VERSION } from "../shared/protocol.ts"
import { ServerConfig, ShellSays, ToServer, type ToShell } from "../shared/shellChannel.ts"
import { openAbout, type AboutDesk } from "./about.ts"
import { openAppearance, type Appearance } from "./appearance.ts"
import { createAgentHost } from "./agent/host.ts"
import { claudeAccount } from "./agent/auth.ts"
import { dailyBackups, restoreBook } from "./backup.ts"
import { openRecords } from "./agent/records.ts"
import { claudeCodeStore } from "./agent/keep.ts"
import { openBook } from "./book.ts"
import { openWriter } from "./commands.ts"
import { createBookServer } from "./http.ts"
import { attachLive } from "./live.ts"
import { watchLoopDelay } from "./loop-delay.ts"
import { LATEST, migrate } from "./migrate.ts"
import { carryOver, places } from "./places.ts"
import { openSettings } from "./settings.ts"

/** How long open connections are given to end before the process leaves anyway. */
const GRACE_MS = 3000
/** How often the day's copy of the book is taken again, if the book changed. */
const DAILY_EVERY_MS = 60 * 60_000

const die = (message: string): never => {
  console.error(message)
  process.exit(1)
}

/** Put back the copy `restore` names, if any; bring the book to this app's version, open it and listen. Returns what
 *  stops it. A copy that cannot be put back, a book that cannot be migrated or opened, or a port that cannot be had, ends
 *  the process — the book left as it was found. */
async function start(config: ServerConfig, appearance: Appearance, about: AboutDesk, listening: (port: number) => void, restore?: string): Promise<() => void> {
  let book: ReturnType<typeof openBook>
  let writer: ReturnType<typeof openWriter>
  let daily: ReturnType<typeof dailyBackups>
  try {
    if (restore) {
      const { kept } = await restoreBook(config.dbPath, restore, { backupDir: config.backupDir, latest: LATEST })
      console.log(`the book was put back from ${restore}${kept ? `; what it was is kept at ${kept}` : ""}`)
    }
    const moved = await migrate(config.dbPath, { backupDir: config.backupDir })
    if (moved.backup) console.log(`book migrated from version ${moved.from} to ${moved.to}; what it was is kept at ${moved.backup}`)
    // two connections: every change goes through the writer; the reader's cannot write
    writer = openWriter(config.dbPath)
    book = openBook(config.dbPath)
    daily = dailyBackups(config.dbPath, join(config.backupDir, "daily"))
  } catch (e) {
    return die(e instanceof Error ? e.message : String(e))
  }
  // A copy of the book a day: as it is opened, every hour it changed, and as the server stops. One that fails is said
  // (it reaches the shell's log) and does not stop the book from being served.
  const takeDaily = (always = false) =>
    daily.take({ always }).then(
      (at) => { if (at) console.log(`the day's copy of the book is kept at ${at}`) },
      (e: unknown) => console.error(`the day's copy of the book could not be kept: ${e instanceof Error ? e.message : String(e)}`),
    )
  void takeDaily(true)
  const hourly = setInterval(() => void takeDaily(), DAILY_EVERY_MS)
  hourly.unref()
  // how long work waited on the server's one thread, said in the log every so often
  const loop = watchLoopDelay()
  const bootId = randomUUID()
  // In tests a recording answers in place of Claude Code. The stand-in is loaded only then: it and its recordings are
  // not in an installed app (scripts/build.ts), and a server told to use one there says so and ends.
  const recorded = config.claudeRecording
    ? await import("./agent/stub-session.ts").catch((e: unknown) => die(e instanceof Error ? e.message : String(e)))
    : null
  // Claude Code's sign-in; in tests, a stand-in told whether it is signed in
  const claude = recorded ? recorded.stubAccount({ signedIn: config.claudeSignedIn ?? true }) : claudeAccount()
  // one store of the app's settings, the page's and the host's (what a new conversation starts at)
  const settings = openSettings(config.settingsPath)
  const server = createBookServer({ book, writer, settings, claude, appearance, about, pagesDir: config.pagesDir, token: config.token, clientDir: config.clientDir, bootId })
  const records = openRecords(config.dbPath)
  // the conversations with Claude; in tests, a recording answers and no Claude Code is started
  const stub = recorded && config.claudeRecording ? recorded.stubSessions(config.claudeRecording, { pace: 2 }) : null
  const host = recorded && config.claudeRecording && stub
    ? createAgentHost({ book, writer, records, settings, agentDir: config.agentDir, store: recorded.stubStore(config.claudeRecording), openSession: stub.open, askModels: stub.askModels })
    : createAgentHost({ book, writer, records, settings, agentDir: config.agentDir, store: claudeCodeStore({ agentDir: config.agentDir, sessionsDir: config.sessionsDir }) })
  const live = attachLive(server, { writer, host, appearance, token: config.token, bootId })
  server.on("error", (e) => die(`could not listen on 127.0.0.1:${config.port}: ${e.message}`))
  server.listen(config.port, "127.0.0.1", () => listening((server.address() as AddressInfo).port))

  let stopping = false
  return () => {
    if (stopping) return
    stopping = true
    clearInterval(hourly)
    loop.stop()
    live.close()
    // each Claude Code is ended and waited for: on its way out it still writes to its conversation's file — and then
    // the day's copy has the book as it is left
    void host.close().catch((e) => console.error("ending Claude Code failed:", e)).then(() => takeDaily()).finally(() => {
      daily.close()
      server.close(() => {
        records.close()
        book.close()
        writer.close()
        process.exit(0)
      })
      server.closeAllConnections()
    })
    setTimeout(() => process.exit(0), GRACE_MS).unref()
  }
}

// Asked to stop with nothing begun, it leaves at once. Asked while the book is being migrated and opened, it leaves
// once that is done: a migration is never cut short.
let starting = false
let stopRequested = false
let stop = (): void => {
  if (starting) stopRequested = true
  else process.exit(0)
}
const begin = (config: ServerConfig, appearance: Appearance, about: AboutDesk, listening: (port: number) => void, restore?: string) => {
  starting = true
  void start(config, appearance, about, listening, restore).then((stopper) => {
    stop = stopper
    if (stopRequested) stopper()
  })
}
process.on("SIGTERM", () => stop())
process.on("SIGINT", () => stop())

if (process.send) {
  const tellShell = (message: ToShell) => process.send?.(message)
  process.on("disconnect", () => stop())
  // the first message starts the server; each after it says the window's theme changed, and may come at any time —
  // while the book is still being opened, too: the theme is held from the first message on
  let appearance: Appearance | null = null
  process.on("message", (message) => {
    if (!appearance) {
      const told = ToServer.safeParse(message)
      if (!told.success) return die(`the shell's first message is not a start:\n${z.prettifyError(told.error)}`)
      const { theme, dbPath, backupDir, logFile } = told.data.start
      // a shell gives its theme as it starts the server: with none, nothing is the shell's to do
      appearance = openAppearance(theme ? { theme, ask: (next) => tellShell({ theme: next }) } : null)
      const about = openAbout({ dbPath, backupDir, logFile: logFile ?? null, shell: theme ? (what) => tellShell({ reveal: what }) : null })
      return begin(told.data.start, appearance, about, (port) => tellShell({ ready: { port, protocol: PROTOCOL_VERSION } }), told.data.restore)
    }
    const said = ShellSays.safeParse(message)
    if (!said.success) return console.error(`the shell said what this server does not know, and it is let be: ${JSON.stringify(message)}`)
    appearance.changed(said.data.theme)
  })
} else {
  // the same places the shell would give it (places.ts): never an installed app's here, which has a shell
  const where = places({ env: process.env, root: resolve(import.meta.dirname, ".."), homeDir: homedir(), packaged: false })
  try {
    for (const to of carryOver(where.carried)) console.log(`brought along from beside the book: ${to}`)
  } catch (e) {
    console.error(`what was kept beside the book could not be brought along: ${e instanceof Error ? e.message : String(e)}`)
  }
  const config = ServerConfig.safeParse({
    port: Number(process.env.FITZ_PORT ?? 0),
    token: randomBytes(32).toString("base64url"),
    dbPath: where.dbPath,
    backupDir: where.backupDir,
    pagesDir: where.pagesDir,
    agentDir: where.agentDir,
    sessionsDir: where.sessionsDir,
    settingsPath: where.settingsPath,
    clientDir: where.clientDir,
  })
  if (!config.success) die(`the settings in the environment are not usable:\n${z.prettifyError(config.error)}`)
  else begin(config.data, openAppearance(null), openAbout({ dbPath: config.data.dbPath, backupDir: config.data.backupDir, logFile: null, shell: null }), (port) => console.log(`fitz server ready: http://127.0.0.1:${port}/?token=${config.data.token}`))
}
