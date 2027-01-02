// Where the app keeps things: the book's beside the book, the app's own beside it too in development, and in an
// installed app — or wherever FITZ_HOME says — the app's in its home and the book's in a folder of that.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, test } from "node:test"

import { carryOver, places } from "./places.ts"

const at = (env: NodeJS.ProcessEnv = {}, packaged = false) => places({ env, root: "/repo", homeDir: "/Users/someone", packaged })

describe("where things are kept", () => {
  test("in development, with nothing said: the development copy, and everything beside it, as before", () => {
    assert.deepEqual(at(), {
      bookDir: "/repo/dev-data/out",
      appDir: "/repo/dev-data/out",
      dbPath: "/repo/dev-data/out/book.db",
      backupDir: "/repo/dev-data/out/backups",
      pagesDir: "/repo/dev-data/out/pages",
      agentDir: "/repo/dev-data/out/agent",
      sessionsDir: "/repo/dev-data/out/sessions",
      settingsPath: "/repo/dev-data/out/settings.json",
      windowStatePath: "/repo/dev-data/out/window.json",
      clientDir: "/repo/app/dist",
      carried: [],
    })
  })

  test("an installed app keeps its own in ~/.fitz and the book's in ~/.fitz/book, bringing along what was kept beside the book", () => {
    assert.deepEqual(at({}, true), {
      bookDir: "/Users/someone/.fitz/book",
      appDir: "/Users/someone/.fitz",
      dbPath: "/Users/someone/.fitz/book/book.db",
      backupDir: "/Users/someone/.fitz/book/backups",
      pagesDir: "/Users/someone/.fitz/book/pages",
      agentDir: "/Users/someone/.fitz/agent",
      sessionsDir: "/Users/someone/.fitz/sessions",
      settingsPath: "/Users/someone/.fitz/settings.json",
      windowStatePath: "/Users/someone/.fitz/window.json",
      clientDir: "/repo/app/dist",
      carried: [
        { from: "/Users/someone/.fitz/book/settings.json", to: "/Users/someone/.fitz/settings.json" },
        { from: "/Users/someone/.fitz/book/window.json", to: "/Users/someone/.fitz/window.json" },
      ],
    })
  })

  test("FITZ_HOME says where the app's home is: in development it is laid out as an installed app's, and an installed app's is there", () => {
    const { clientDir: _, ...installed } = at({}, true)
    for (const packaged of [false, true]) {
      const { clientDir: __, ...said } = at({ FITZ_HOME: "/Users/someone/.fitz" }, packaged)
      assert.deepEqual(said, installed)
      assert.equal(at({ FITZ_HOME: "/elsewhere" }, packaged).dbPath, "/elsewhere/book/book.db")
    }
  })

  test("FITZ_DB says where the book is: what is the book's is beside it, and with no home the app's own is too", () => {
    const beside = at({ FITZ_DB: "/tmp/run/book/book.db" })
    assert.equal(beside.bookDir, "/tmp/run/book")
    assert.equal(beside.backupDir, "/tmp/run/book/backups")
    assert.equal(beside.pagesDir, "/tmp/run/book/pages")
    assert.equal(beside.settingsPath, "/tmp/run/book/settings.json")
    assert.equal(beside.agentDir, "/tmp/run/book/agent")
    assert.deepEqual(beside.carried, [])
    // with a home, only the book's follow the book
    const home = at({ FITZ_DB: "/tmp/run/book/book.db", FITZ_HOME: "/h" })
    assert.equal(home.backupDir, "/tmp/run/book/backups")
    assert.equal(home.settingsPath, "/h/settings.json")
    assert.deepEqual(home.carried.map((c) => c.from), ["/tmp/run/book/settings.json", "/tmp/run/book/window.json"])
  })

  test("each place said on its own is that place, whatever the rest; and what is said is not brought along from elsewhere", () => {
    const said = at({
      FITZ_HOME: "/h", FITZ_BACKUP_DIR: "/b", FITZ_PAGES_DIR: "/p", FITZ_AGENT_DIR: "/a", FITZ_SESSIONS_DIR: "/s",
      FITZ_SETTINGS: "/set.json", FITZ_WINDOW_STATE: "/win.json", FITZ_CLIENT_DIR: "/c",
    }, true)
    assert.deepEqual(
      [said.backupDir, said.pagesDir, said.agentDir, said.sessionsDir, said.settingsPath, said.windowStatePath, said.clientDir],
      ["/b", "/p", "/a", "/s", "/set.json", "/win.json", "/c"],
    )
    assert.equal(said.dbPath, "/h/book/book.db")
    assert.deepEqual(said.carried, [])
  })
})

describe("what was kept beside the book, brought along once", () => {
  let dir: string
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-places-")) })
  after(() => rmSync(dir, { recursive: true, force: true }))

  test("a file not yet in its new place is copied there from the old, which stays as it was", () => {
    const from = join(dir, "a", "book", "settings.json")
    const to = join(dir, "a", "home", "settings.json")
    mkdirSync(join(dir, "a", "book"), { recursive: true })
    writeFileSync(from, "{\"claudeWidth\":400}")
    assert.deepEqual(carryOver([{ from, to }]), [to])
    assert.equal(readFileSync(to, "utf8"), "{\"claudeWidth\":400}")
    assert.equal(readFileSync(from, "utf8"), "{\"claudeWidth\":400}")
    assert.deepEqual(readdirSync(join(dir, "a", "home")), ["settings.json"])
  })

  test("one already in its new place is left alone; with none in the old place nothing is made", () => {
    const from = join(dir, "b", "book", "settings.json")
    const to = join(dir, "b", "home", "settings.json")
    mkdirSync(join(dir, "b", "book"), { recursive: true })
    mkdirSync(join(dir, "b", "home"), { recursive: true })
    writeFileSync(from, "old")
    writeFileSync(to, "new")
    assert.deepEqual(carryOver([{ from, to }, { from: join(dir, "b", "book", "window.json"), to: join(dir, "b", "home", "window.json") }]), [])
    assert.equal(readFileSync(to, "utf8"), "new")
    assert.deepEqual(readdirSync(join(dir, "b", "home")), ["settings.json"])
  })
})