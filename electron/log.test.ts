// The app's log file: one record a line, kept small, with the launch's secret never in it.
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync, mkdirSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, test } from "node:test"

import { openLog } from "./log.ts"

const AT = new Date("2026-12-02T04:05:06.789Z")
const now = () => AT

describe("the log", () => {
  let dir: string
  let n = 0
  const fresh = () => join(dir, `${++n}`, "logs")
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-log-")) })
  after(() => rmSync(dir, { recursive: true, force: true }))

  test("nothing is made until something is written; then the folder and the file are", () => {
    const at = fresh()
    const log = openLog(at, { now })
    assert.equal(existsSync(at), false)
    log.write("shell", "info", "server ready")
    assert.equal(log.file, join(at, "fitz.log"))
    assert.equal(readFileSync(log.file, "utf8"), "2026-12-02T04:05:06.789Z info  [shell] server ready\n")
  })

  test("each record is one line; a text of several lines goes on indented, and ends without blank lines", () => {
    const log = openLog(fresh(), { now })
    log.write("server", "error", "Error: the book is locked\r\n    at open (book.ts:1)\n\n")
    log.write("page", "warn", "slow")
    assert.equal(
      readFileSync(log.file, "utf8"),
      "2026-12-02T04:05:06.789Z error [server] Error: the book is locked\n" +
        "      at open (book.ts:1)\n" +
        "2026-12-02T04:05:06.789Z warn  [page] slow\n",
    )
  })

  test("the secrets are hidden wherever they stand", () => {
    const secret = "s3cr3t-token-of-this-launch-0123456789abcdef"
    const log = openLog(fresh(), { now, secrets: [secret, ""] })
    log.write("shell", "error", `could not load http://127.0.0.1:1/?token=${secret}\nagain: ${secret}`)
    const kept = readFileSync(log.file, "utf8")
    assert.equal(kept.includes(secret), false)
    assert.match(kept, /\?token=\[hidden\]\n {2}again: \[hidden\]\n$/)
  })

  test("past its limit the file is moved aside, once: the log never holds more than twice the limit", () => {
    const log = openLog(fresh(), { now, limit: 200 })
    for (let i = 0; i < 20; i++) log.write("server", "info", `line ${i} ${"x".repeat(30)}`)
    const aside = `${log.file}.1`
    assert.ok(statSync(log.file).size <= 200)
    assert.ok(statSync(aside).size <= 200)
    assert.match(readFileSync(log.file, "utf8"), /line 19 /)
    assert.match(readFileSync(aside, "utf8"), /line 1[0-8] /)
    assert.doesNotMatch(readFileSync(aside, "utf8"), /line 0 /)
  })

  test("a log left by an earlier launch is gone on with, and moved aside if it is already full", () => {
    const at = fresh()
    mkdirSync(at, { recursive: true })
    writeFileSync(join(at, "fitz.log"), "earlier\n")
    openLog(at, { now }).write("shell", "info", "again")
    assert.equal(readFileSync(join(at, "fitz.log"), "utf8"), "earlier\n2026-12-02T04:05:06.789Z info  [shell] again\n")

    writeFileSync(join(at, "fitz.log"), "y".repeat(200))
    openLog(at, { now, limit: 200 }).write("shell", "info", "new")
    assert.equal(readFileSync(join(at, "fitz.log.1"), "utf8"), "y".repeat(200))
    assert.equal(readFileSync(join(at, "fitz.log"), "utf8"), "2026-12-02T04:05:06.789Z info  [shell] new\n")
  })

  test("a log that cannot be written stops nothing: it is said once, and writing goes on once it can", () => {
    const at = fresh()
    mkdirSync(join(at, ".."), { recursive: true })
    writeFileSync(at, "a file where the folder should be")
    const complaints: unknown[] = []
    const log = openLog(at, { now, complain: (e) => complaints.push(e) })
    log.write("shell", "info", "one")
    log.write("shell", "info", "two")
    assert.equal(complaints.length, 1)

    rmSync(at)
    log.write("shell", "info", "three")
    assert.equal(readFileSync(log.file, "utf8"), "2026-12-02T04:05:06.789Z info  [shell] three\n")
    assert.equal(complaints.length, 1)
  })
})
