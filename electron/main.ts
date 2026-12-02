// The shell: one window, and the server it starts and stops. It holds none of the book — the page asks the server.
//
// The window is closed off from Node and from everything but this app's own server: sandboxed, no preload (the page
// needs nothing of the shell yet), no navigation elsewhere, no new windows, no permissions.
import { randomBytes } from "node:crypto"
import { enableCompileCache } from "node:module"
import { dirname, join, resolve } from "node:path"

import { BrowserWindow, Menu, app, dialog, nativeTheme, session, shell } from "electron"

import { crashCounter } from "./crashes.ts"
import { openLog, type Level } from "./log.ts"
import { appMenu } from "./menu.ts"
import { createServerProcess, type RunningServer } from "./server-process.ts"

// compiled code is kept between launches, so the next one starts faster
enableCompileCache()

const ROOT = resolve(import.meta.dirname, "..")
/** The server, or the window's page, that keeps crashing is not started again: this many times within 5 minutes is the end. */
const RESTARTS = 3
const RESTART_WINDOW_MS = 5 * 60_000

let win: BrowserWindow | null = null
let quitting = false
const serverCrashes = crashCounter({ withinMs: RESTART_WINDOW_MS })
const pageCrashes = crashCounter({ withinMs: RESTART_WINDOW_MS })

const dbPath = process.env.FITZ_DB ?? join(ROOT, "dev-data/out/book.db")
// new on every launch; it goes to the server over the IPC channel, never in the environment or the arguments, and is
// never written to the log
const token = randomBytes(32).toString("base64url")
// the Mac's place for an installed app's logs (~/Library/Logs/fitz); in development, beside the book, as its other folders
const log = openLog(process.env.FITZ_LOG_DIR ?? (app.isPackaged ? app.getPath("logs") : join(dirname(dbPath), "logs")), { secrets: [token] })

/** What the shell says goes to its own output, for whoever started it, and to the log. */
function say(level: Level, text: string): void {
  if (level === "info") console.log(`[shell] ${text}`)
  else console.error(`[shell] ${text}`)
  log.write("shell", level, text)
}

/** Say why the app cannot go on, and end it. */
function fatal(title: string, words: string[]): void {
  say("error", `${title}\n${words.join("\n")}`)
  dialog.showErrorBox(title, words.join("\n"))
  app.exit(1)
}

const server = createServerProcess({
  entry: join(ROOT, "server/main.ts"),
  config: {
    port: Number(process.env.FITZ_PORT ?? 0),
    token,
    dbPath,
    backupDir: join(dirname(dbPath), "backups"),
    // the scanned pages sit beside the book, as the import left them
    pagesDir: process.env.FITZ_PAGES_DIR ?? join(dirname(dbPath), "pages"),
    // Development keeps Claude's folders beside the development copy. The real ones (~/.fitz/agent, ~/.fitz/sessions)
    // hold the translator's earlier conversations and are used only once the real book is moved (docs/assistant.md §3).
    agentDir: process.env.FITZ_AGENT_DIR ?? join(dirname(dbPath), "agent"),
    sessionsDir: process.env.FITZ_SESSIONS_DIR ?? join(dirname(dbPath), "sessions"),
    // how the window is laid out, beside the development copy for now, as Claude's folders are
    settingsPath: process.env.FITZ_SETTINGS ?? join(dirname(dbPath), "settings.json"),
    clientDir: join(ROOT, "app/dist"),
  },
  onCrash(words) {
    if (quitting) return
    const n = serverCrashes.count()
    if (n >= RESTARTS) return fatal("fitz's server keeps stopping", words)
    say("error", `the server stopped; starting it again (${n} of ${RESTARTS - 1})`)
    server.start().then(open, (e: Error) => fatal("fitz's server could not be started again", [e.message]))
  },
  onLine(level, line) {
    if (level === "info") console.log(`[server] ${line}`)
    else console.error(`[server] ${line}`)
    log.write("server", level, line)
  },
})

/** Point the window at the server. The page keeps nothing the server does not hold, so a restart is a reload. */
function open(running: RunningServer): void {
  say("info", `server ready pid=${running.pid} port=${running.port}`)
  win?.loadURL(running.door).catch((e: Error) => say("error", `the page could not be loaded: ${e.message}`))
}

function createWindow(running: RunningServer): BrowserWindow {
  const origin = new URL(running.url).origin
  const window = new BrowserWindow({
    width: 1280,
    height: 800,
    // shown once the page has drawn, over the page's own background: no white flash
    show: false,
    // No title bar of the system's: the page's header is in its place, and only the window's three buttons stay, at the
    // middle of it. The overlay tells the page where they are, in CSS (env(titlebar-area-*), app/src/index.css).
    titleBarStyle: "hidden",
    titleBarOverlay: true,
    trafficLightPosition: { x: 20, y: 25 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#0a0a0a" : "#ffffff",
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  window.once("ready-to-show", () => {
    window.show()
    say("info", `window shown ${Math.round(process.uptime() * 1000)} ms after launch`)
  })
  // what goes wrong in the page is in the log, with nothing of the log in the page: its warnings and errors, and what
  // nothing caught there (Chromium says those as errors too)
  window.webContents.on("console-message", ({ level, message, sourceId, lineNumber }) => {
    if (level === "warning" || level === "error") log.write("page", level === "warning" ? "warn" : "error", `${message} (${sourceId}:${lineNumber})`)
  })
  // The page's process gone (crashed, killed, out of memory): it is loaded again — the server holds the book, and the
  // page's cookie still lets it in — unless it keeps going.
  window.webContents.on("render-process-gone", (_event, { reason, exitCode }) => {
    if (reason === "clean-exit" || quitting) return
    const n = pageCrashes.count()
    if (n >= RESTARTS) return fatal("fitz's window keeps failing", [`its page stopped (${reason}, exit code ${exitCode})`])
    say("error", `the page stopped (${reason}, exit code ${exitCode}); loading it again (${n} of ${RESTARTS - 1})`)
    window.webContents.reload()
  })
  window.on("unresponsive", () => say("warn", "the window is not responding"))
  window.on("responsive", () => say("info", "the window responds again"))
  // the window is this app's page and nothing else: links to the web open in the person's browser
  window.webContents.on("will-navigate", (event, url) => {
    if (new URL(url).origin !== origin) event.preventDefault()
  })
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith("https://")) void shell.openExternal(url)
    return { action: "deny" }
  })
  window.on("closed", () => { win = null })
  return window
}

if (!app.requestSingleInstanceLock()) {
  // one fitz at a time, on one book: this launch brings the running one forward and ends — said, so that a run that
  // shows an older window is not taken for this code
  say("info", "fitz is already running: its window was brought forward and this launch ends. Quit it (⌘Q) to start this one.")
  app.quit()
} else {
  // the server starts at once, beside Electron's own startup
  const starting = server.start()
  starting.catch(() => {}) // heard below, once the app can show why

  app.on("second-instance", () => {
    if (win?.isMinimized()) win.restore()
    win?.focus()
  })
  app.on("window-all-closed", () => app.quit())
  // the server is stopped before the app leaves; were the shell killed instead, the server ends itself (server/main.ts)
  app.on("before-quit", (event) => {
    if (quitting) return
    quitting = true
    event.preventDefault()
    void server.stop().finally(() => app.quit())
  })
  process.on("SIGTERM", () => app.quit())
  process.on("SIGINT", () => app.quit())

  void app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, allow) => allow(false))
    Menu.setApplicationMenu(appMenu({ logFile: log.file }))
    try {
      const running = await starting
      win = createWindow(running)
      open(running)
    } catch (e) {
      fatal("fitz could not open the book", [e instanceof Error ? e.message : String(e)])
    }
  })
}
