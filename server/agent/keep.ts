// A copy of each conversation's file, against Claude Code's sweep of its own (it removes conversation files after 30
// days). The file is copied whole and never read here: its format is Claude Code's. When the original is gone the copy
// is put back in its place, so the conversation can be read and gone on with (docs/assistant.md §5).
import { copyFileSync, existsSync, mkdirSync, realpathSync, renameSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"

import { getSessionMessages } from "@anthropic-ai/claude-agent-sdk"

/** Where Claude Code keeps the conversations it had in a working folder: under its config folder's projects/, in a
 *  folder named from the working folder's real path with every character that is not a letter or a digit made "-". */
export const sessionFile = (sessionId: string, cwd: string, configDir = process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude")) =>
  join(configDir, "projects", realpathSync(cwd).replace(/[^A-Za-z0-9]/g, "-"), `${sessionId}.jsonl`)

/** Claude Code's ids are uuids; nothing else is made into a path. */
const isSessionId = (id: string) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(id)

export type SessionKeeper = ReturnType<typeof sessionKeeper>

export function sessionKeeper({ cwd, keepDir, configDir }: {
  /** Claude's working folder (it must exist). */
  cwd: string
  /** Where the copies are kept. */
  keepDir: string
  /** Claude Code's config folder; its own default when not given. */
  configDir?: string
}) {
  const original = (id: string) => sessionFile(id, cwd, configDir)
  const copy = (id: string) => join(keepDir, `${id}.jsonl`)
  /** Copy to a name of its own first, then rename: a copy cut short never stands in a whole one's place. */
  const place = (from: string, to: string) => {
    mkdirSync(dirname(to), { recursive: true })
    const partial = `${to}.partial`
    copyFileSync(from, partial)
    renameSync(partial, to)
  }
  return {
    /** Copy the conversation's file as it is now. False when Claude Code has not written one. */
    save(sessionId: string): boolean {
      if (!isSessionId(sessionId) || !existsSync(original(sessionId))) return false
      place(original(sessionId), copy(sessionId))
      return true
    },
    /** Put the copy back where Claude Code looks, when the original is gone. True when it did. */
    restore(sessionId: string): boolean {
      if (!isSessionId(sessionId) || existsSync(original(sessionId)) || !existsSync(copy(sessionId))) return false
      place(copy(sessionId), original(sessionId))
      return true
    },
  }
}

/** Claude Code's files of the conversations, as the host uses them: read back, kept, put back. */
export interface SessionStore {
  /** What was said in a conversation, as Claude Code kept it: the SDK reads the file; the app does not parse it. */
  read: (sessionId: string) => Promise<unknown[]>
  save: (sessionId: string) => boolean
  restore: (sessionId: string) => boolean
}

/** The real store: Claude Code's own files for the working folder, and the app's copies of them. */
export function claudeCodeStore({ agentDir, sessionsDir }: { agentDir: string; sessionsDir: string }): SessionStore {
  mkdirSync(agentDir, { recursive: true })
  const keeper = sessionKeeper({ cwd: agentDir, keepDir: sessionsDir })
  return {
    // always with the folder: without it the SDK looks through every project of the person's
    read: (sessionId) => getSessionMessages(sessionId, { dir: agentDir, includeSystemMessages: true }),
    save: keeper.save,
    restore: keeper.restore,
  }
}
