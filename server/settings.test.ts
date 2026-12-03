// The app's settings file: kept whole, read forgivingly, and never in the way of opening the book.
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, test } from "node:test"

import { openSettings } from "./settings.ts"

describe("the app's settings", () => {
  let dir: string
  let n = 0
  const fresh = () => join(dir, `${++n}`, "settings.json")
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-settings-")) })
  after(() => rmSync(dir, { recursive: true, force: true }))

  test("with no file there is nothing set, and no file is made by asking", () => {
    const path = fresh()
    assert.deepEqual(openSettings(path).get(), { claudeWidth: null })
    assert.deepEqual(readdirSync(dir).includes(`${n}`), false)
  })

  test("what is saved is there when the file is opened again; what is not named stays", () => {
    const path = fresh()
    const settings = openSettings(path)
    assert.deepEqual(settings.save({ claudeWidth: 480 }), { claudeWidth: 480 })
    assert.deepEqual(settings.save({}), { claudeWidth: 480 })
    assert.deepEqual(settings.get(), { claudeWidth: 480 })
    assert.deepEqual(openSettings(path).get(), { claudeWidth: 480 })
    assert.deepEqual(openSettings(path).save({ claudeWidth: null }), { claudeWidth: null })
    assert.deepEqual(openSettings(path).get(), { claudeWidth: null })
    // written to a name of its own and renamed: nothing but the file is left
    assert.deepEqual(readdirSync(join(path, "..")), ["settings.json"])
  })

  test("a file that cannot be read as settings is nothing set, and said; the next save makes it whole", () => {
    for (const broken of ["{ not json", "[]", "null", JSON.stringify({ claudeWidth: "wide" }), JSON.stringify({ claudeWidth: -1 })]) {
      const path = fresh()
      openSettings(path).save({ claudeWidth: 400 })
      writeFileSync(path, broken)
      const said: string[] = []
      const settings = openSettings(path, (words) => said.push(words))
      assert.deepEqual(settings.get(), { claudeWidth: null }, broken)
      assert.equal(said.length, 1, broken)
      assert.match(said[0]!, /settings/)
      settings.save({ claudeWidth: 500 })
      assert.deepEqual(openSettings(path).get(), { claudeWidth: 500 })
    }
  })

  test("a setting this app does not know, written by a later one, is left in the file", () => {
    const path = fresh()
    openSettings(path).save({ claudeWidth: 400 })
    writeFileSync(path, JSON.stringify({ claudeWidth: 400, later: { any: "thing" } }))
    const settings = openSettings(path, () => assert.fail("nothing to say"))
    assert.deepEqual(settings.get(), { claudeWidth: 400 })
    settings.save({ claudeWidth: 420 })
    assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { claudeWidth: 420, later: { any: "thing" } })
  })
})
