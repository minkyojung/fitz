// The shell: one window, and the server it starts and stops. It holds none of the book — the page asks the server.
//
// The window is closed off from Node and from everything but this app's own server: sandboxed, no preload (the page
// needs nothing of the shell yet), no navigation elsewhere, no new windows, no permissions.
import { randomBytes } from "node:crypto"
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs"
import { enableCompileCache } from "node:module"
import { homedir, tmpdir } from "node:os"
import { basename, join, resolve } from "node:path"

import { BrowserWindow, Menu, app, dialog, nativeTheme, screen, session, shell } from "electron"

import type { Revealable, Theme } from "../shared/protocol.ts"
import { carryOver, places } from "../server/places.ts"

import { crashCounter } from "./crashes.ts"
import { openLog, type Level } from "./log.ts"
import { appMenu } from "./menu.ts"
import { recover } from "./recover.ts"
import { createServerProcess, type RunningServer } from "./server-process.ts"
import { openWindowState, placeWindow } from "./window-state.ts"

// compiled code is kept between launches, so the next one starts faster
enableCompileCache()

// the repository, or the installed app's files: this file is one folder down in either (electron/, or built, dist/)
const ROOT = resolve(import.meta.dirname, "..")
/** Whether this is the built shell (scripts/build.ts): the server it starts is then the built one beside it. */
const BUILT = !import.meta.filename.endsWith(".ts")
/** The server, or the window's page, that keeps crashing is not started again: this many times within 5 minutes is the end. */
const RESTARTS = 3
const RESTART_WINDOW_MS = 5 * 60_000

let win: BrowserWindow | null = null
let quitting = false
const serverCrashes = crashCounter({ withinMs: RESTART_WINDOW_MS })
const pageCrashes = crashCounter({ withinMs: RESTART_WINDOW_MS })

// where everything is kept: an installed app's in ~/.fitz, development's beside the development copy (server/places.ts)
const where = places({ env: process.env, root: ROOT, homeDir: homedir(), packaged: app.isPackaged })
const { dbPath, backupDir } = where
// new on every launch; it goes to the server over the IPC channel, never in the environment or the arguments, and is
// never written to the log
const token = randomBytes(32).toString("base64url")
// the Mac's place for an installed app's logs (~/Library/Logs/fitz); in development, with the app's other folders
const log = openLog(process.env.FITZ_LOG_DIR ?? (app.isPackaged ? app.getPath("logs") : join(where.appDir, "logs")), { secrets: [token] })

/** What the shell says goes to its own output, for whoever started it, and to the log. */
function say(level: Level, text: string): void {
  if (level === "info") console.log(`[shell] ${text}`)
  else console.error(`[shell] ${text}`)
  log.write("shell", level, text)
}

const messageOf = (e: unknown) => (e instanceof Error ? e.message : String(e))

// What the app kept beside the book before it had a home of its own — the page's settings, the window's state — is
// brought along, once, before either is read. One that cannot be is said, and the app opens as on a first launch.
try {
  for (const to of carryOver(where.carried)) say("info", `brought along from beside the book: ${to}`)
} catch (e) {
  say("warn", `what was kept beside the book could not be brought along: ${messageOf(e)}`)
}
// the window as it was left, and the theme chosen: the shell's, kept where the page's settings are
const windowState = openWindowState(where.windowStatePath, (words) => say("warn", words))
/** Keep some of the window's state: a write that fails is said, and the app goes on. */
function keepWindow(some: Parameters<typeof windowState.save>[0]): void {
  try {
    windowState.save(some)
  } catch (e) {
    say("warn", `the window's state was not kept: ${messageOf(e)}`)
  }
}
/** The window's theme, as kept: applied, kept and told to the running server whenever it is chosen — in the menu, or
 *  as the page asked through the server (docs/settings.md §2.1). The menu is made again to show it. */
let theme: Theme = windowState.get().theme
function chooseTheme(chosen: Theme): void {
  theme = chosen
  nativeTheme.themeSource = chosen
  keepWindow({ theme: chosen })
  setMenu()
  server.tell({ theme: chosen })
}
function setMenu(): void {
  Menu.setApplicationMenu(appMenu({ logFile: log.file, onRestore: () => void restoreFromBackup(), theme: { now: theme, choose: chooseTheme } }))
}

/** Show a place of the book's in Finder, as the page asked through the server: one the shell knows, by name. */
function reveal(what: Revealable): void {
  if (what === "book") return shell.showItemInFolder(dbPath)
  if (what === "logs") return shell.showItemInFolder(log.file)
  void shell.openPath(backupDir).then((failed) => { if (failed) say("warn", `the backups' folder could not be shown: ${failed}`) })
}

/** The window as on a first launch, and the least it is made: below 768 px the sidebar slides over instead, and the
 *  book and Claude's panel (at most half) share the window — at 720 the book keeps 360 px; below 480 px high, the header
 *  leaves the text no room. */
const FIRST_SIZE = { width: 1280, height: 800 }
const LEAST = { width: 720, height: 480 }
/** How long the window is still after it is moved or resized before where it is is kept. */
const STILL_MS = 500

/** Say why the app cannot go on, and end it. */
function fatal(title: string, words: string[]): void {
  say("error", `${title}\n${words.join("\n")}`)
  dialog.showErrorBox(title, words.join("\n"))
  app.exit(1)
}

const server = createServerProcess({
  entry: BUILT ? join(import.meta.dirname, "server.mjs") : join(ROOT, "server/main.ts"),
  config: {
    port: Number(process.env.FITZ_PORT ?? 0),
    token,
    dbPath,
    backupDir,
    // the scanned pages sit beside the book, as the import left them
    pagesDir: where.pagesDir,
    // Development keeps Claude's folders beside the development copy. The real ones (~/.fitz/agent, ~/.fitz/sessions)
    // hold the translator's earlier conversations: an installed app's, and FITZ_HOME's (docs/assistant.md §3).
    agentDir: where.agentDir,
    sessionsDir: where.sessionsDir,
    // how the window is laid out: the app's own, with Claude's folders
    settingsPath: where.settingsPath,
    clientDir: where.clientDir,
    logFile: log.file,
  },
  theme: () => theme,
  onTheme: chooseTheme,
  onReveal: reveal,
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

/** The copy of the book the person picks and says to put back, or null if they pick none or think better of it. */
async function chooseBackup(): Promise<string | null> {
  const picked = await dialog.showOpenDialog({ title: "Restore from a Backup", defaultPath: join(backupDir, "daily"), properties: ["openFile"], filters: [{ name: "fitz book", extensions: ["db"] }] })
  const from = picked.filePaths[0]
  if (picked.canceled || !from) return null
  const { response } = await dialog.showMessageBox({
    type: "warning",
    message: `Put the book back as it was in ${basename(from)}?`,
    detail: "The book as it is now is not deleted: it is kept in the backups folder, and can be put back the same way. Conversations with Claude newer than this copy no longer show in the list.",
    buttons: ["Restore", "Cancel"],
    defaultId: 0,
    cancelId: 1,
  })
  return response === 0 ? from : null
}

/** The copy at `from` laid aside, -wal and all, to be put back from there: a server stopping takes the day's copy as it
 *  goes, and that may be the very file picked. `clear` takes it away once it is put back, or is not. */
function layAside(from: string): { path: string; clear: () => void } {
  const aside = mkdtempSync(join(tmpdir(), "fitz-restore-"))
  const path = join(aside, basename(from))
  for (const beside of ["", "-wal"]) if (existsSync(from + beside)) copyFileSync(from + beside, path + beside)
  return { path, clear: () => rmSync(aside, { recursive: true, force: true }) }
}

let restoring = false
/** File ▸ Restore from a Backup…: the server is stopped and started again on the copy. A copy that cannot be put back is
 *  said, and the server is started again on the book as it was. */
async function restoreFromBackup(): Promise<void> {
  if (restoring) return
  restoring = true
  try {
    const from = await chooseBackup()
    if (!from) return
    let copy: ReturnType<typeof layAside>
    try {
      copy = layAside(from)
    } catch (e) {
      dialog.showErrorBox("The backup could not be read", messageOf(e))
      return
    }
    say("info", `putting the book back from ${from}`)
    await server.stop()
    try {
      open(await server.start(copy.path))
    } catch (e) {
      const why = messageOf(e).replaceAll(copy.path, from)
      say("error", `the book could not be put back: ${why}`)
      dialog.showErrorBox("The book could not be put back", `${why}\n\nThe book is as it was.`)
      await server.start().then(open, (e2: Error) => fatal("fitz's server could not be started again", [e2.message]))
    } finally {
      copy.clear()
    }
  } finally {
    restoring = false
  }
}

function createWindow(running: RunningServer): BrowserWindow {
  const origin = new URL(running.url).origin
  // where it was left, if a screen there is now shows it; else as on a first launch, in the middle
  const left = windowState.get()
  const at = placeWindow(left.bounds, screen.getAllDisplays().map((display) => display.workArea), LEAST)
  const window = new BrowserWindow({
    ...(at ?? FIRST_SIZE),
    minWidth: LEAST.width,
    minHeight: LEAST.height,
    // shown once the page has drawn, over the page's own background: no white flash
    show: false,
    // No title bar of the system's: the page's header is in its place, and only the window's three buttons stay, at the
    // middle of it. The overlay tells the page where they are, in CSS (env(titlebar-area-*), app/src/index.css).
    titleBarStyle: "hidden",
    titleBarOverlay: true,
    // 16 in and 21 down: as far in from the window's edge as what is under them in the sidebar starts (its 8 px and
    // the 8 inside an item), their middle (28) level with the headers' (app/src/index.css)
    trafficLightPosition: { x: 16, y: 21 },
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#0a0a0a" : "#ffffff",
    webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false },
  })
  window.once("ready-to-show", () => {
    // maximized shows it too
    if (left.maximized) window.maximize()
    window.show()
    if (left.fullScreen) window.setFullScreen(true)
    say("info", `window shown ${Math.round(process.uptime() * 1000)} ms after launch`)
  })
  // where it is, kept once it is still, and as it closes: its size and place before it was maximized or made full screen
  let still: NodeJS.Timeout | undefined
  const keepWhere = () => {
    clearTimeout(still)
    if (window.isDestroyed()) return
    const { x, y, width, height } = window.getNormalBounds()
    keepWindow({ bounds: { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) }, maximized: window.isMaximized(), fullScreen: window.isFullScreen() })
  }
  const later = () => {
    clearTimeout(still)
    still = setTimeout(keepWhere, STILL_MS)
  }
  window.on("resize", later)
  window.on("move", later)
  window.on("maximize", later)
  window.on("unmaximize", later)
  window.on("enter-full-screen", later)
  window.on("leave-full-screen", later)
  window.on("close", keepWhere)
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
    // the theme chosen, before the window is made: its background, and the page, are drawn in it from the first
    nativeTheme.themeSource = theme
    setMenu()
    let running: RunningServer | null
    try {
      running = await starting
    } catch (e) {
      // when a copy is most needed: said why, the person may put one back from here
      say("error", `fitz could not open the book\n${messageOf(e)}`)
      running = await recover(messageOf(e), {
        ask: async (why) => {
          const { response } = await dialog.showMessageBox({ type: "error", message: "fitz could not open the book", detail: why, buttons: ["Quit", "Restore from a Backup…"], defaultId: 1, cancelId: 0 })
          return response === 1 ? "restore" : "quit"
        },
        choose: chooseBackup,
        startOn: async (from) => {
          const copy = layAside(from)
          say("info", `putting the book back from ${from}`)
          try {
            return await server.start(copy.path)
          } catch (e2) {
            throw new Error(messageOf(e2).replaceAll(copy.path, from))
          } finally {
            copy.clear()
          }
        },
      })
      if (!running) return app.exit(1)
    }
    win = createWindow(running)
    open(running)
  })
}
