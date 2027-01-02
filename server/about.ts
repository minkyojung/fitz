// This app and where it keeps the book, as the settings' About says (docs/settings.md §1), and showing those places in
// Finder: the shell's to do, asked by name — the page never says a path, and the shell opens only the places it knows.
import { readFileSync } from "node:fs"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"

import pkg from "../package.json" with { type: "json" }
import type { About, Revealable } from "../shared/protocol.ts"
import { RequestError } from "./book.ts"

/** fitz's version, as its package says: read as it is run in development, and put in the file as an app is built. */
const VERSION = pkg.version

/** The Claude Code the SDK runs, as the SDK's package says (its exports leave the file out: it is read beside the SDK's
 *  entry); null when it cannot be read. */
function claudeCodeVersion(): string | null {
  try {
    const sdk = createRequire(import.meta.url).resolve("@anthropic-ai/claude-agent-sdk")
    const said: unknown = JSON.parse(readFileSync(join(dirname(sdk), "package.json"), "utf8"))
    const version = typeof said === "object" && said !== null ? (said as { claudeCodeVersion?: unknown }).claudeCodeVersion : null
    return typeof version === "string" ? version : null
  } catch {
    return null
  }
}

export type AboutDesk = ReturnType<typeof openAbout>

/** `shell`: how to ask the shell to show a place in Finder; null with no shell (the server run alone). */
export function openAbout({ dbPath, backupDir, logFile, shell }: { dbPath: string; backupDir: string; logFile: string | null; shell: ((what: Revealable) => void) | null }) {
  const claudeCode = claudeCodeVersion()
  return {
    get: (): About => ({ version: VERSION, claudeCode, book: dbPath, backups: backupDir, logs: logFile, reveal: shell !== null }),
    /** Ask the shell to show this place in Finder. Refused with no shell to ask. */
    reveal(what: Revealable): void {
      if (!shell) throw new RequestError(409, "places are shown in Finder by fitz's app")
      shell(what)
    },
  }
}
