// Whether Claude Code is signed in, and a way to sign in — both Claude Code's own, run as the conversations run it (the
// same binary, the same environment, so the same place for the sign-in). The app asks and opens; it never sees, keeps
// or passes on a credential: the person signs in to the unmodified binary themselves (docs/architecture.md §4).
import { execFile } from "node:child_process"
import { chmodSync, mkdtempSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { z } from "zod"

import type { ClaudeAuth } from "../../shared/protocol.ts"
import { claudeBinary, ownEnv } from "./session.ts"

/** Claude Code's sign-in, as the page may ask of it: whether it is signed in, and a way to sign in. */
export interface ClaudeAccount {
  auth(): Promise<ClaudeAuth | null>
  signIn(): Promise<void>
}

/** The account of the Claude Code the conversations run: its binary, their environment. */
export function claudeAccount(): ClaudeAccount {
  const env = ownEnv(process.env)
  return {
    async auth() {
      let binary: string
      try {
        binary = claudeBinary()
      } catch {
        return null
      }
      return claudeAuth({ binary, env })
    },
    signIn: () =>
      openSignIn({
        binary: claudeBinary(),
        env,
        folder: mkdtempSync(join(tmpdir(), "fitz-sign-in-")),
        open: (path) => new Promise((resolve, reject) => execFile("open", [path], (e) => (e ? reject(e) : resolve()))),
      }),
  }
}

/** Of what `claude auth status` says, only this is read: not the account's email, not its organization. */
const Status = z.object({ loggedIn: z.boolean(), authMethod: z.string() })

/** Ask Claude Code. null when it cannot be told — no binary, an answer that is not one, none in time: not a sign-out,
 *  and nothing is held back for it. Signed out, Claude Code exits with 1 and says so all the same. */
export function claudeAuth({ binary, env, timeoutMs = 15_000 }: { binary: string; env: Record<string, string>; timeoutMs?: number }): Promise<ClaudeAuth | null> {
  return new Promise((resolve) => {
    execFile(binary, ["auth", "status"], { env, timeout: timeoutMs, maxBuffer: 64 * 1024 }, (error, stdout) => {
      if (error && (error.killed || typeof error.code !== "number")) return resolve(null)
      try {
        const said = Status.safeParse(JSON.parse(stdout))
        resolve(said.success ? { loggedIn: said.data.loggedIn, method: said.data.authMethod } : null)
      } catch {
        resolve(null)
      }
    })
  })
}

/** A word for the shell, quoted whatever is in it. */
const quoted = (word: string) => `'${word.replaceAll("'", `'\\''`)}'`

/** Open Claude Code's own sign-in, in Terminal, for the person to go through: a .command file (which Terminal runs) in
 *  `folder`, running the binary's `auth login` with the conversations' place for the sign-in, if they have one of
 *  their own. Nothing else of the environment is written into it. */
export async function openSignIn({ binary, env, folder, open }: {
  binary: string
  env: Record<string, string>
  folder: string
  /** How the file is opened: macOS's `open`, in the app. */
  open: (path: string) => Promise<void>
}): Promise<void> {
  const path = join(folder, "Sign in to Claude.command")
  const place = env.CLAUDE_CONFIG_DIR ? `export CLAUDE_CONFIG_DIR=${quoted(env.CLAUDE_CONFIG_DIR)}\n` : ""
  writeFileSync(path, `#!/bin/sh\n${place}exec ${quoted(binary)} auth login\n`)
  chmodSync(path, 0o700)
  await open(path)
}
