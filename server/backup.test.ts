// A copy of the book a day, taken while the app runs: one file, sound before it is trusted, the last 14 days kept.
import assert from "node:assert/strict"
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { dailyBackups, one, restoreBook, tableCounts } from "./backup.ts"
import { LATEST } from "./migrate.ts"
import { newBook } from "./testing.ts"

const DAY = (d: number) => new Date(2026, 11, d, 9, 30)

describe("a copy of the book a day", () => {
  let dir: string
  let n = 0
  /** A book of its own, with the folder its copies go to. */
  const fresh = async () => {
    const at = join(dir, `${++n}`)
    mkdirSync(at)
    return { path: await newBook(join(at, "book.db")), daily: join(at, "backups", "daily") }
  }
  const write = (path: string, value: string) => {
    const db = new DatabaseSync(path)
    try { db.prepare("INSERT OR REPLACE INTO meta(key, value) VALUES ('test', ?)").run(value) } finally { db.close() }
  }
  const read = (path: string) => {
    const db = new DatabaseSync(path, { readOnly: true })
    try { return { mode: one(db, "PRAGMA journal_mode"), integrity: one(db, "PRAGMA integrity_check"), test: one(db, "SELECT value FROM meta WHERE key = 'test'") ?? null, counts: tableCounts(db) } } finally { db.close() }
  }
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-daily-")) })
  after(() => rmSync(dir, { recursive: true, force: true }))

  test("the day's copy is one file, sound, holding what the book holds", async () => {
    const { path, daily } = await fresh()
    write(path, "first")
    const backups = dailyBackups(path, daily, { now: () => DAY(2) })
    try {
      const taken = await backups.take({ always: true })
      assert.equal(taken, join(daily, "book.2026-12-02.db"))
      assert.deepEqual(readdirSync(daily), ["book.2026-12-02.db"])
      const copy = read(taken)
      assert.equal(copy.mode, "delete")
      assert.equal(copy.integrity, "ok")
      assert.equal(copy.test, "first")
      assert.deepEqual(copy.counts, read(path).counts)
    } finally {
      backups.close()
    }
  })

  test("taken again the same day it takes the copy's place, but only once the book has changed", async () => {
    const { path, daily } = await fresh()
    const backups = dailyBackups(path, daily, { now: () => DAY(2) })
    try {
      const taken = (await backups.take({ always: true }))!
      const made = statSync(taken).mtimeMs
      assert.equal(await backups.take(), null, "nothing changed: no copy")
      assert.equal(statSync(taken).mtimeMs, made)

      write(path, "changed")
      assert.equal(await backups.take(), taken)
      assert.equal(read(taken).test, "changed")
      assert.deepEqual(readdirSync(daily), ["book.2026-12-02.db"])
    } finally {
      backups.close()
    }
  })

  test("what is written while the copy is taken is not half in it: the copy is the book at one moment", async () => {
    const { path, daily } = await fresh()
    const backups = dailyBackups(path, daily, { now: () => DAY(2) })
    const writer = new DatabaseSync(path)
    try {
      writer.exec("CREATE TABLE filler(x); ")
      const fill = writer.prepare("INSERT INTO filler VALUES (randomblob(4000))")
      for (let i = 0; i < 500; i++) fill.run()
      const taking = backups.take({ always: true })
      for (let i = 0; i < 20; i++) fill.run()
      const copy = read((await taking)!)
      assert.equal(copy.integrity, "ok")
      assert.ok([500, 520].includes(copy.counts.get("filler")!), `the copy holds the book before or after the writes, not between: ${copy.counts.get("filler")}`)
    } finally {
      writer.close()
      backups.close()
    }
  })

  test("a copy that is not sound does not take the place of a sound one, and leaves nothing behind", async () => {
    const good = await fresh()
    write(good.path, "sound")
    const first = dailyBackups(good.path, good.daily, { now: () => DAY(2) })
    const kept = (await first.take({ always: true }))!
    first.close()

    // another book of the same name, damaged, whose copies go to the same folder
    const damaged = await fresh()
    const db = new DatabaseSync(damaged.path)
    db.exec("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE")
    const pageSize = Number(one(db, "PRAGMA page_size"))
    const pages = Number(one(db, "PRAGMA page_count"))
    db.close()
    const fd = openSync(damaged.path, "r+")
    for (let page = 2; page < pages; page++) writeSync(fd, Buffer.alloc(pageSize, 0xab), 0, pageSize, (page - 1) * pageSize)
    closeSync(fd)

    const second = dailyBackups(damaged.path, good.daily, { now: () => DAY(2) })
    try {
      await assert.rejects(second.take({ always: true }))
    } finally {
      second.close()
    }
    assert.deepEqual(readdirSync(good.daily), ["book.2026-12-02.db"])
    assert.equal(read(kept).test, "sound")
  })

  test("only the last 14 days are kept; nothing else in the folder is touched, and a copy left half made is cleared", async () => {
    const { path, daily } = await fresh()
    mkdirSync(daily, { recursive: true })
    writeFileSync(join(daily, "notes.txt"), "the translator's")
    writeFileSync(join(daily, "book.2026-11-30.db.partial"), "left by a launch that died")
    writeFileSync(join(daily, "book.2026-11-30.db.partial-journal"), "and its journal")
    let day = 1
    const backups = dailyBackups(path, daily, { now: () => DAY(day) })
    try {
      for (; day <= 16; day++) await backups.take({ always: true })
    } finally {
      backups.close()
    }
    const days = Array.from({ length: 14 }, (_, i) => `book.2026-12-${String(i + 3).padStart(2, "0")}.db`)
    assert.deepEqual(readdirSync(daily).sort(), [...days, "notes.txt"].sort())
    assert.ok(!existsSync(join(daily, "book.2026-12-01.db")))
  })
})

describe("putting a copy back in the book's place", () => {
  let dir: string
  let n = 0
  const fresh = async () => {
    const at = join(dir, `${++n}`)
    mkdirSync(at)
    return { path: await newBook(join(at, "book.db")), backupDir: join(at, "backups") }
  }
  const valueIn = (path: string) => {
    const db = new DatabaseSync(path, { readOnly: true })
    try { return one(db, "SELECT value FROM meta WHERE key = 'test'") ?? null } finally { db.close() }
  }
  const set = (db: DatabaseSync, value: string) => db.prepare("INSERT OR REPLACE INTO meta(key, value) VALUES ('test', ?)").run(value)
  const now = () => new Date(2026, 11, 2, 9, 30, 5)
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-restore-")) })
  after(() => rmSync(dir, { recursive: true, force: true }))

  test("the copy takes the book's place; the book as it was is kept whole, what was only in its -wal included", async () => {
    const { path, backupDir } = await fresh()
    const db = new DatabaseSync(path)
    set(db, "the day before")
    const backups = dailyBackups(path, join(backupDir, "daily"), { now })
    const copy = (await backups.take({ always: true }))!
    backups.close()
    // written after the copy, and left in the -wal: the book is closed the way a crash closes it
    db.exec("PRAGMA wal_autocheckpoint = 0")
    set(db, "the latest")
    assert.ok(existsSync(`${path}-wal`))

    const { kept } = await restoreBook(path, copy, { backupDir, latest: LATEST, now: now() })
    db.close()
    assert.equal(kept, join(backupDir, "book.before-restore.20261202-093005.db"))
    assert.equal(valueIn(path), "the day before")
    assert.ok(!existsSync(`${path}-wal`) || statSync(`${path}-wal`).size === 0)
    assert.equal(valueIn(kept!), "the latest", "the book as it was, -wal and all")
    assert.equal(readdirSync(join(backupDir, "daily")).length, 1, "the copy put back is still there")
    assert.deepEqual(readdirSync(join(path, "..")).filter((f) => f.includes("restoring")), [])

    // and the book as it was can be put back the same way, what was only in its -wal included
    assert.ok(existsSync(`${kept}-wal`))
    await restoreBook(path, kept!, { backupDir, latest: LATEST, now: now() })
    assert.equal(valueIn(path), "the latest")
  })

  test("a book that is damaged, or gone, can still be put back from a copy", async () => {
    const { path, backupDir } = await fresh()
    const db = new DatabaseSync(path)
    set(db, "sound")
    db.close()
    const backups = dailyBackups(path, join(backupDir, "daily"), { now })
    const copy = (await backups.take({ always: true }))!
    backups.close()

    writeFileSync(path, "not a database at all")
    await restoreBook(path, copy, { backupDir, latest: LATEST, now: now() })
    assert.equal(valueIn(path), "sound")

    rmSync(path)
    for (const beside of ["-wal", "-shm"]) rmSync(path + beside, { force: true })
    const { kept } = await restoreBook(path, copy, { backupDir, latest: LATEST, now: now() })
    assert.equal(kept, null, "there was no book to keep")
    assert.equal(valueIn(path), "sound")
  })

  test("a file that is not a sound fitz book of this app's version or before is refused, and nothing is touched", async () => {
    const { path, backupDir } = await fresh()
    const db = new DatabaseSync(path)
    set(db, "the book")
    db.close()
    // the book's files, and nothing new beside them; a candidate opened to be judged has its own -wal and -shm
    const files = () => readdirSync(join(path, "..")).filter((f) => !f.startsWith("candidate-")).sort()
    const before = files()
    const refused = async (make: (at: string) => void | Promise<void>, why: RegExp) => {
      const at = join(path, "..", `candidate-${Math.random().toString(36).slice(2)}.db`)
      await make(at)
      const around = files()
      await assert.rejects(restoreBook(path, at, { backupDir, latest: LATEST, now: now() }), why)
      assert.deepEqual(files(), around, "nothing moved")
      assert.equal(valueIn(path), "the book")
      for (const f of readdirSync(join(path, "..")).filter((f) => f.startsWith("candidate-"))) rmSync(join(path, "..", f), { recursive: true, force: true })
    }
    await refused((at) => writeFileSync(at, "not a database at all"), /not a fitz book|not a database|file is not a database/i)
    await refused((at) => { const other = new DatabaseSync(at); other.exec("CREATE TABLE something(x)"); other.close() }, /not a fitz book/)
    await refused(async (at) => {
      await newBook(at)
      const newer = new DatabaseSync(at)
      newer.exec(`PRAGMA user_version = ${LATEST + 1}`)
      newer.close()
    }, /newer fitz/)
    await assert.rejects(restoreBook(path, join(dir, "nowhere.db"), { backupDir, latest: LATEST, now: now() }), /no file/)
    for (const f of files()) if (!before.includes(f)) rmSync(join(path, "..", f), { recursive: true, force: true })
  })
})
