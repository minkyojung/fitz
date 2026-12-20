// What the shell (Electron main) and the server say to each other over the child process's IPC channel:
// one closed list, each message checked on receipt. The server's settings travel here, not in its
// environment or arguments, so nothing it starts later inherits the token.
import { z } from "zod"

import { Revealable, Theme } from "./protocol.ts"

export const ServerConfig = z.strictObject({
  /** 0 = any free port. */
  port: z.int().min(0).max(65535),
  /** The secret a page must present; new on every launch. */
  token: z.string().min(32),
  /** The book's database file. */
  dbPath: z.string().min(1),
  /** Where a backup is kept before the book is migrated. */
  backupDir: z.string().min(1),
  /** The book's scanned pages: their pictures are given from here and from nowhere else. */
  pagesDir: z.string().min(1),
  /** Claude's working folder: an empty folder, away from the book. Claude Code keeps a conversation's file under a name
   *  made from this path, so a conversation is found again only while the path stays the same. */
  agentDir: z.string().min(1),
  /** Where copies of the conversation files are kept, against Claude Code's own 30-day sweep. */
  sessionsDir: z.string().min(1),
  /** The file the app's own settings are kept in (server/settings.ts); it is made when something is first kept. */
  settingsPath: z.string().min(1),
  /** Tests only: Claude Code is not started; a recording of that name (server/agent/fixtures) answers instead. */
  claudeRecording: z.string().optional(),
  /** Tests only, with a recording: whether Claude Code is taken to be signed in. Signing in makes it so, as the
   *  translator going through the sign-in would; nothing is opened. */
  claudeSignedIn: z.boolean().optional(),
  /** The built page (app/dist). */
  clientDir: z.string().min(1),
  /** The window's theme as the shell has it, which the page may have the shell change (`ToShell.theme`). None when no
   *  shell would hear of a change — then the page cannot choose one. */
  theme: Theme.optional(),
  /** The shell's log file, for the settings' About to name. None with no shell. */
  logFile: z.string().min(1).optional(),
})
export type ServerConfig = z.infer<typeof ServerConfig>

/** Shell → server. `restore`: a copy of the book to put in its place before it is opened (server/backup.ts). Apart from
 *  the settings, which every start is given again: a server started again after a crash does not put it back again. */
export const ToServer = z.strictObject({ start: ServerConfig, restore: z.string().min(1).optional() })
export type ToServer = z.infer<typeof ToServer>

/** Shell → server, after the start: the window's theme is now this (chosen in the menu, or as the page asked). */
export const ShellSays = z.strictObject({ theme: Theme })
export type ShellSays = z.infer<typeof ShellSays>

/** Server → shell: first that it is ready; then, any number of times, that the page asks for this theme, or to see this
 *  place of the book's in Finder (by name: the shell knows where each is). */
export const Ready = z.strictObject({ ready: z.strictObject({ port: z.int().min(1).max(65535), protocol: z.int() }) })
export const ToShell = z.union([Ready, z.strictObject({ theme: Theme }), z.strictObject({ reveal: Revealable })])
export type ToShell = z.infer<typeof ToShell>
