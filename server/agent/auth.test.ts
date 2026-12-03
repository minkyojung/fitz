// Whether Claude Code is signed in, asked of Claude Code itself; and a way to sign in that is Claude Code's own.
// A stand-in binary answers here: a script that says what `claude auth status` says.
import assert from "node:assert/strict"
import { chmodSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, test } from "node:test"

import { claudeAuth, openSignIn } from "./auth.ts"

describe("Claude Code's sign-in", () => {
  let dir: string
  let n = 0
  /** A stand-in for Claude Code: prints `out` and exits with `code`, after `wait` seconds. */
  const binary = (out: string, code = 0, wait = 0) => {
    const path = join(dir, `claude-${++n}`)
    writeFileSync(path, `#!/bin/sh\n${wait ? `sleep ${wait}\n` : ""}cat <<'EOF'\n${out}\nEOF\nexit ${code}\n`)
    chmodSync(path, 0o755)
    return path
  }
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-auth-")) })
  after(() => rmSync(dir, { recursive: true, force: true }))

  test("signed in: the way it is signed in, and nothing else of what Claude Code says (the account's email, its organization)", async () => {
    const said = JSON.stringify({ loggedIn: true, authMethod: "claude.ai", email: "someone@example.com", orgId: "org-1", loginExpiresAt: "2026-12-29T05:11:32.849Z" })
    assert.deepEqual(await claudeAuth({ binary: binary(said), env: {} }), { loggedIn: true, method: "claude.ai" })
  })

  test("signed out: Claude Code says so, and exits with 1", async () => {
    assert.deepEqual(await claudeAuth({ binary: binary(JSON.stringify({ loggedIn: false, authMethod: "none" }), 1), env: {} }), { loggedIn: false, method: "none" })
  })

  test("what cannot be told is null — not a sign-out: a binary not there, an answer that is not one, one too slow", async () => {
    assert.equal(await claudeAuth({ binary: join(dir, "nowhere"), env: {} }), null)
    assert.equal(await claudeAuth({ binary: binary("not json at all"), env: {} }), null)
    assert.equal(await claudeAuth({ binary: binary(JSON.stringify({ loggedIn: "yes" })), env: {} }), null)
    assert.equal(await claudeAuth({ binary: binary(JSON.stringify({ loggedIn: true, authMethod: "claude.ai" }), 0, 2), env: {}, timeoutMs: 200 }), null)
  })

  test("it is asked with the environment given: the conversations' own, where the sign-in is", async () => {
    const path = join(dir, `claude-env`)
    writeFileSync(path, `#!/bin/sh\nprintf '{"loggedIn": true, "authMethod": "%s"}' "$CLAUDE_CONFIG_DIR"\n`)
    chmodSync(path, 0o755)
    assert.deepEqual(await claudeAuth({ binary: path, env: { CLAUDE_CONFIG_DIR: "/somewhere/else" } }), { loggedIn: true, method: "/somewhere/else" })
  })

  test("signing in opens, in Terminal, Claude Code's own sign-in — the same binary, the same place for the sign-in", async () => {
    const opened: string[] = []
    await openSignIn({ binary: "/Applications/fitz.app/it's here/claude", env: { CLAUDE_CONFIG_DIR: "/Users/x/.claude-fitz", PATH: "/bin" }, folder: dir, open: async (path) => { opened.push(path) } })
    assert.equal(opened.length, 1)
    const script = readFileSync(opened[0]!, "utf8")
    assert.ok(opened[0]!.endsWith(".command"), "a .command file: Terminal runs it")
    assert.ok(statSync(opened[0]!).mode & 0o100, "it can be run")
    assert.match(script, /^#!\/bin\/sh\n/)
    assert.match(script, /export CLAUDE_CONFIG_DIR='\/Users\/x\/\.claude-fitz'\n/)
    assert.match(script, /exec '\/Applications\/fitz\.app\/it'\\''s here\/claude' auth login\n/)
    assert.doesNotMatch(script, /PATH/, "nothing else of the environment")

    // without a place of its own for the sign-in, Claude Code's usual one
    await openSignIn({ binary: "/b/claude", env: {}, folder: dir, open: async (path) => { opened.push(path) } })
    assert.doesNotMatch(readFileSync(opened[1]!, "utf8"), /CLAUDE_CONFIG_DIR/)
  })
})
