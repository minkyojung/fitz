// The app's log: what the shell, the server and the page said, in one file the person can open (Help ▸ Show Logs).
// Kept on this Mac only — what goes wrong may quote the book. Plain Node, so that it is tested without Electron.
//
// One record a line: time, level, where it came from, what was said; a text of several lines goes on indented.
// Written as it is said (a crash loses nothing), and kept small: past its limit the file is moved aside, once.
import { appendFileSync, existsSync, mkdirSync, renameSync, statSync } from "node:fs"
import { join } from "node:path"

export type Level = "info" | "warn" | "error"
export type Source = "shell" | "server" | "page"

/** How large the file grows before it is moved aside: the log is never more than twice this. */
const LIMIT = 2 * 1024 * 1024

export interface Log {
  readonly file: string
  write(source: Source, level: Level, text: string): void
}

export function openLog(dir: string, { limit = LIMIT, secrets = [], now = () => new Date(), complain = (e: unknown) => process.stderr.write(`[shell] the log cannot be written: ${String(e)}\n`) }: {
  limit?: number
  /** Words never to be written, such as the launch's token: each is written as [hidden]. */
  secrets?: string[]
  now?: () => Date
  /** Told the first time the log cannot be written; it is not told again. */
  complain?: (e: unknown) => void
} = {}): Log {
  const file = join(dir, "fitz.log")
  const hidden = secrets.filter(Boolean)
  /** The file's size, learned at the first write. */
  let size: number | null = null
  let complained = false

  function record(source: Source, level: Level, text: string): string {
    for (const secret of hidden) text = text.replaceAll(secret, "[hidden]")
    const lines = text.trimEnd().split(/\r?\n/)
    return `${now().toISOString()} ${level.padEnd(5)} [${source}] ${lines.join("\n  ")}\n`
  }

  return {
    file,
    write(source, level, text) {
      const line = record(source, level, text)
      try {
        if (size === null) {
          mkdirSync(dir, { recursive: true })
          size = existsSync(file) ? statSync(file).size : 0
        }
        const bytes = Buffer.byteLength(line)
        if (size > 0 && size + bytes > limit) {
          renameSync(file, `${file}.1`)
          size = 0
        }
        appendFileSync(file, line)
        size += bytes
      } catch (e) {
        // learned again at the next write, which may find the folder back
        size = null
        if (!complained) complain(e)
        complained = true
      }
    },
  }
}
