// The window as it was left: kept in a file of the shell's, read forgivingly, and opened where it can be seen.
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, test } from "node:test"

import { openWindowState, placeWindow } from "./window-state.ts"

const NOTHING = { bounds: null, maximized: false, fullScreen: false, theme: "system" }

describe("the window's state, kept", () => {
  let dir: string
  let n = 0
  const fresh = () => join(dir, `${++n}`, "window.json")
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-window-")) })
  after(() => rmSync(dir, { recursive: true, force: true }))

  test("with no file it is as on a first launch, and no file is made by asking", () => {
    const path = fresh()
    assert.deepEqual(openWindowState(path).get(), NOTHING)
    assert.equal(readdirSync(dir).includes(`${n}`), false)
  })

  test("what is saved is there for the next launch; what is not named stays; nothing but the file is left", () => {
    const path = fresh()
    const state = openWindowState(path)
    state.save({ bounds: { x: 10, y: 30, width: 1000, height: 700 }, maximized: true })
    state.save({ theme: "dark" })
    const want = { bounds: { x: 10, y: 30, width: 1000, height: 700 }, maximized: true, fullScreen: false, theme: "dark" }
    assert.deepEqual(state.get(), want)
    assert.deepEqual(openWindowState(path).get(), want)
    assert.deepEqual(readdirSync(join(path, "..")), ["window.json"])
  })

  test("what cannot be read is as on a first launch, said; one value that cannot be read is that one alone", () => {
    for (const broken of ["{ not json", "[]", "null"]) {
      const path = fresh()
      openWindowState(path).save({ theme: "dark" })
      writeFileSync(path, broken)
      const said: string[] = []
      assert.deepEqual(openWindowState(path, (words) => said.push(words)).get(), NOTHING, broken)
      assert.equal(said.length, 1, broken)
    }
    const path = fresh()
    openWindowState(path).save({ theme: "dark" })
    writeFileSync(path, JSON.stringify({ theme: "sepia", maximized: true, bounds: { x: 0, y: 0, width: -5, height: 10 }, later: 1 }))
    const said: string[] = []
    const state = openWindowState(path, (words) => said.push(words))
    assert.deepEqual(state.get(), { ...NOTHING, maximized: true })
    assert.match(said[0]!, /theme, bounds|bounds, theme/)
    // a later app's own is left in the file
    state.save({ fullScreen: true })
    assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { maximized: true, later: 1, fullScreen: true })
  })
})

describe("where the window opens", () => {
  const laptop = { x: 0, y: 25, width: 1440, height: 875 }
  const monitor = { x: 1440, y: 0, width: 2560, height: 1415 }
  const least = { width: 720, height: 480 }

  test("where it was, on a screen there is now", () => {
    assert.deepEqual(placeWindow({ x: 100, y: 60, width: 1200, height: 800 }, [laptop], least), { x: 100, y: 60, width: 1200, height: 800 })
    assert.deepEqual(placeWindow({ x: 2000, y: 100, width: 1600, height: 1000 }, [laptop, monitor], least), { x: 2000, y: 100, width: 1600, height: 1000 })
  })

  test("nowhere it can be seen — its screen is gone, or its top is off every screen — and it opens as on a first launch", () => {
    assert.equal(placeWindow({ x: 2000, y: 100, width: 1600, height: 1000 }, [laptop], least), null)
    assert.equal(placeWindow({ x: 100, y: -500, width: 1200, height: 400 }, [laptop], least), null)
    assert.equal(placeWindow({ x: 1420, y: 60, width: 1200, height: 800 }, [laptop], least), null)
    assert.equal(placeWindow(null, [laptop], least), null)
  })

  test("larger than its screen now, it is made to fit it; never smaller than the least", () => {
    assert.deepEqual(placeWindow({ x: 1500, y: 0, width: 2500, height: 1400 }, [laptop, { ...monitor }], least), { x: 1500, y: 0, width: 2500, height: 1400 })
    assert.deepEqual(placeWindow({ x: 0, y: 25, width: 2500, height: 1400 }, [laptop], least), { x: 0, y: 25, width: 1440, height: 875 })
    assert.deepEqual(placeWindow({ x: 0, y: 25, width: 300, height: 200 }, [laptop], least), { x: 0, y: 25, width: 720, height: 480 })
  })
})
