// Where the app keeps things, decided in one place: the shell asks here, and so does the server run by hand.
//
// Three kinds of place. The app itself (its code, the built page) is where it was built or installed. What is the
// book's — its database, its scanned pages, its backups — is beside the book. What is the app's own — its settings, the
// window's state, Claude's working folder and the copies of the conversations — is in the app's home.
//
// An installed app's home is ~/.fitz, and its book is in ~/.fitz/book: where the translator's book and conversations
// already are (docs/data-contract.md §7). In development there is no home: the book is the development copy, and the
// app's own things lie beside it, as they always have. FITZ_HOME gives a home all the same — the app run from this
// repository on the translator's own book, or a test of the installed layout in a folder of no account.
//
// Each place can still be said on its own (FITZ_DB, FITZ_PAGES_DIR, …), and what is said wins.
import { copyFileSync, existsSync, mkdirSync, renameSync } from "node:fs"
import { dirname, join } from "node:path"

export interface Places {
  /** The folder the book is in: what is the book's is beside it. */
  bookDir: string
  /** The app's home, or with none the book's folder: what is the app's own is here. */
  appDir: string
  dbPath: string
  backupDir: string
  pagesDir: string
  agentDir: string
  sessionsDir: string
  settingsPath: string
  /** The shell's own file (electron/window-state.ts). */
  windowStatePath: string
  /** The built page. */
  clientDir: string
  /** What the app kept beside the book before it had a home, and where each is kept now (carryOver). */
  carried: { from: string; to: string }[]
}

export function places({ env, root, homeDir, packaged }: {
  env: NodeJS.ProcessEnv
  /** The repository, or the installed app's files: `app/dist` is under it. */
  root: string
  /** The person's home folder. */
  homeDir: string
  /** Whether this is an installed app. */
  packaged: boolean
}): Places {
  const home = env.FITZ_HOME ?? (packaged ? join(homeDir, ".fitz") : null)
  const dbPath = env.FITZ_DB ?? (home === null ? join(root, "dev-data/out/book.db") : join(home, "book/book.db"))
  const bookDir = dirname(dbPath)
  const appDir = home ?? bookDir
  // the app's own files that lay beside the book before there was a home: each is brought along unless its place is said
  const carried: Places["carried"] = []
  const own = (said: string | undefined, name: string) => {
    if (said !== undefined) return said
    if (appDir !== bookDir) carried.push({ from: join(bookDir, name), to: join(appDir, name) })
    return join(appDir, name)
  }
  return {
    bookDir,
    appDir,
    dbPath,
    backupDir: env.FITZ_BACKUP_DIR ?? join(bookDir, "backups"),
    pagesDir: env.FITZ_PAGES_DIR ?? join(bookDir, "pages"),
    // not brought along: a conversation is found by its working folder's path, and these were never beside the real book
    agentDir: env.FITZ_AGENT_DIR ?? join(appDir, "agent"),
    sessionsDir: env.FITZ_SESSIONS_DIR ?? join(appDir, "sessions"),
    settingsPath: own(env.FITZ_SETTINGS, "settings.json"),
    windowStatePath: own(env.FITZ_WINDOW_STATE, "window.json"),
    clientDir: env.FITZ_CLIENT_DIR ?? join(root, "app/dist"),
    carried,
  }
}

/** Bring along what was kept beside the book: each file not yet in its new place is copied there from the old, once —
 *  the old one stays, and is never read again. Returns the places filled. Copied under a name of its own first, then
 *  renamed: a copy cut short never stands in the file's place. */
export function carryOver(carried: Places["carried"]): string[] {
  const filled: string[] = []
  for (const { from, to } of carried) {
    if (existsSync(to) || !existsSync(from)) continue
    mkdirSync(dirname(to), { recursive: true })
    copyFileSync(from, `${to}.partial`)
    renameSync(`${to}.partial`, to)
    filled.push(to)
  }
  return filled
}