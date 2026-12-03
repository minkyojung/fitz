// Keeping the conversations' files, in folders made for the test: nothing of the person's own is touched.
import assert from "node:assert/strict"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { after, before, describe, test } from "node:test"

import { sessionFile, sessionKeeper } from "./keep.ts"

describe("keeping the conversations' files", () => {
  let dir: string
  let cwd: string
  let configDir: string
  let keepDir: string
  const ID = "0f3c9a52-7b1e-4c0d-9e55-1a2b3c4d5e6f"
  before(() => {
    dir = mkdtempSync(join(tmpdir(), "fitz-keep-"))
    cwd = join(dir, "agent dir")
    configDir = join(dir, "claude")
    keepDir = join(dir, "sessions")
    mkdirSync(cwd)
  })
  after(() => rmSync(dir, { recursive: true, force: true }))

  test("Claude Code's file for a conversation is under its projects, in a folder named from the working folder's real path", () => {
    const file = sessionFile(ID, cwd, configDir)
    assert.equal(file, join(configDir, "projects", realpathSync(cwd).replace(/[^A-Za-z0-9]/g, "-"), `${ID}.jsonl`))
    assert.ok(!/[ /]/.test(file.slice(join(configDir, "projects").length + 1, -`/${ID}.jsonl`.length)), "the folder's name has no space and no slash")
  })

  test("a file is copied whole, again whenever asked; when the original is gone the copy is put back, and only then", () => {
    const keeper = sessionKeeper({ cwd, keepDir, configDir })
    const original = sessionFile(ID, cwd, configDir)
    assert.equal(keeper.save(ID), false, "nothing written yet: nothing to copy")
    assert.equal(keeper.restore(ID), false, "and nothing to put back")
    assert.equal(existsSync(keepDir), false)

    mkdirSync(dirname(original), { recursive: true })
    writeFileSync(original, "one\n")
    assert.equal(keeper.save(ID), true)
    assert.equal(readFileSync(join(keepDir, `${ID}.jsonl`), "utf8"), "one\n")
    writeFileSync(original, "one\ntwo\n")
    assert.equal(keeper.save(ID), true)
    assert.equal(readFileSync(join(keepDir, `${ID}.jsonl`), "utf8"), "one\ntwo\n")
    assert.deepEqual(readdirSync(keepDir), [`${ID}.jsonl`], "no half-made copy is left")

    // the original is there: it is the truth, and is not written over
    writeFileSync(original, "one\ntwo\nthree\n")
    assert.equal(keeper.restore(ID), false)
    assert.equal(readFileSync(original, "utf8"), "one\ntwo\nthree\n")

    // Claude Code swept it away, folder and all
    rmSync(dirname(original), { recursive: true })
    assert.equal(keeper.restore(ID), true)
    assert.equal(readFileSync(original, "utf8"), "one\ntwo\n")
    assert.equal(keeper.restore(ID), false)
  })

  test("only a session id is made into a path", () => {
    const keeper = sessionKeeper({ cwd, keepDir, configDir })
    for (const id of ["../../etc/passwd", "", "not-a-uuid", `${ID}/../x`]) {
      assert.equal(keeper.save(id), false, id)
      assert.equal(keeper.restore(id), false, id)
    }
  })
})
