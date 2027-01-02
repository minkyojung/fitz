// Migrating a book's database, on throwaway copies of the development copy: the copy in dev-data/ is never changed here.
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { LATEST, MIGRATIONS, migrate, type Migration } from "./migrate.ts"
import { bookCopy, ofTheRealBook } from "./testing.ts"

const ROOT = resolve(import.meta.dirname, "..")
const SCHEMA = readFileSync(join(ROOT, "db/schema.sql"), "utf8")

const one = (db: DatabaseSync, sql: string) => Object.values(db.prepare(sql).get() ?? {})[0]
/** Everything a book database holds, as text: each table's rows in order, with the schema. Two databases with the same dump hold the same book. */
function dump(path: string): string {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    const tables = db.prepare("SELECT name, sql FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all()
    const rows = tables.filter((t) => String(t.sql).startsWith("CREATE TABLE")).map((t) => [t.name, db.prepare(`SELECT * FROM "${t.name}" ORDER BY rowid`).all()])
    return JSON.stringify({ tables, rows })
  } finally {
    db.close()
  }
}
const state = (path: string) => {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    return { version: one(db, "PRAGMA user_version"), journal: one(db, "PRAGMA journal_mode"), integrity: one(db, "PRAGMA integrity_check") }
  } finally {
    db.close()
  }
}

describe("migrating a book", () => {
  let dir: string
  let n = 0
  before(() => {
    dir = mkdtempSync(join(tmpdir(), "fitz-migrate-"))
  })
  after(() => rmSync(dir, { recursive: true, force: true }))

  /** A fresh copy of the book as the prototype left it (version 0), in a folder of its own. */
  const fresh = () => bookCopy(join(dir, String(n++)), "prototype")
  const backups = (backupDir: string) => (existsSync(backupDir) ? readdirSync(backupDir) : [])

  test("the book becomes version 1: WAL, with the undo floor at its last change, and nothing else touched", ofTheRealBook, async () => {
    const { path, backupDir } = await fresh()
    assert.deepEqual(state(path), { version: 0, journal: "delete", integrity: "ok" })
    const before = dump(path)
    const sql0 = new DatabaseSync(path, { readOnly: true })
    const lastOp = Number(one(sql0, "SELECT coalesce(max(id), 0) FROM ops"))
    const counts0 = sql0.prepare("SELECT (SELECT count(*) FROM segment) s, (SELECT count(*) FROM ops) o, (SELECT count(*) FROM meta) m, (SELECT max(version) FROM segment) v").get()
    sql0.close()
    assert.ok(lastOp > 0, "the copy has a history of changes")

    const done = await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 1) })

    assert.equal(done.from, 0)
    assert.equal(done.to, 1)
    assert.deepEqual(state(path), { version: 1, journal: "wal", integrity: "ok" })
    const db = new DatabaseSync(path, { readOnly: true })
    try {
      assert.equal(one(db, "SELECT value FROM meta WHERE key = 'undo_floor'"), String(lastOp))
      assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), [])
      const counts1 = db.prepare("SELECT (SELECT count(*) FROM segment) s, (SELECT count(*) FROM ops) o, (SELECT count(*) FROM meta) m, (SELECT max(version) FROM segment) v").get()
      assert.deepEqual({ ...counts1 }, { ...counts0, m: Number(counts0?.m) + 1 }, "only meta gained a row; no paragraph version moved")
      assert.equal(one(db, "SELECT count(*) FROM ops WHERE undone <> 0"), 0, "no old change was marked undone")
    } finally {
      db.close()
    }
    // the same book, but for the one new meta row
    const parsed = (text: string) => JSON.parse(text) as { tables: unknown; rows: [string, Record<string, unknown>[]][] }
    const was = parsed(before)
    const is = parsed(dump(path))
    assert.deepEqual(is.tables, was.tables, "the schema is as it was")
    for (const [name, rows] of is.rows) {
      const old = was.rows.find(([t]) => t === name)?.[1]
      assert.deepEqual(name === "meta" ? rows.filter((r) => r.key !== "undo_floor") : rows, old, `table ${name}`)
    }

    // a backup of what was there before, itself a sound database
    assert.ok(done.backup && existsSync(done.backup))
    assert.deepEqual(backups(backupDir).length, 1)
    assert.deepEqual(state(done.backup), { version: 0, journal: "delete", integrity: "ok" })
    assert.equal(dump(done.backup), before)
  })

  test("version 2 adds a table for drafts and touches nothing else; each step up keeps a backup of what was", async () => {
    const { path, backupDir } = await fresh()
    await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 1) })
    const parsed = (text: string) => JSON.parse(text) as { tables: { name: string }[]; rows: [string, unknown[]][] }
    const was = parsed(dump(path))
    const done = await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 2) })
    assert.deepEqual({ from: done.from, to: done.to }, { from: 1, to: 2 })
    assert.deepEqual(state(path), { version: 2, journal: "wal", integrity: "ok" })
    const is = parsed(dump(path))
    assert.deepEqual(is.tables.map((t) => t.name).filter((name) => !was.tables.some((t) => t.name === name)), ["draft"])
    assert.deepEqual(is.rows.find(([name]) => name === "draft")?.[1], [])
    assert.deepEqual(is.rows.filter(([name]) => name !== "draft"), was.rows)
    // each backup is one file: nothing of it is left in a -wal beside it, so putting it back is a plain copy
    assert.ok(backups(backupDir).every((name) => name.endsWith(".db")), backups(backupDir).join(", "))
    assert.deepEqual(backups(backupDir).map((name) => name.split(".")[1]).sort(), ["v0", "v1"])
    assert.deepEqual(state(done.backup!), { version: 1, journal: "delete", integrity: "ok" })
    assert.deepEqual(parsed(dump(done.backup!)), was, "the backup holds the book as it was at version 1")
    assert.ok(backups(backupDir).every((name) => name.endsWith(".db")), "looking at a backup leaves nothing beside it")
  })

  test("version 3 gives drafts a side; the translation drafts there are kept as the translation's", async () => {
    const { path, backupDir } = await fresh()
    await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 2) })
    const db = new DatabaseSync(path)
    const segment = Number(one(db, "SELECT min(id) FROM segment"))
    db.prepare("INSERT INTO draft(segment_id, target_doc, base_version, saved_at) VALUES (?, ?, 7, '2026-11-28 01:02:03')").run(segment, '{"type":"doc","content":[{"type":"paragraph"}]}')
    db.close()
    await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 3) })
    const after = new DatabaseSync(path, { readOnly: true })
    try {
      assert.equal(one(after, "PRAGMA user_version"), 3)
      assert.deepEqual(after.prepare("SELECT * FROM draft").all().map((r) => ({ ...r })), [{ segment_id: segment, side: "target", doc: '{"type":"doc","content":[{"type":"paragraph"}]}', base_version: 7, saved_at: "2026-11-28 01:02:03" }])
      assert.deepEqual(after.prepare("PRAGMA table_info(draft)").all().map((c) => c.name), ["segment_id", "side", "doc", "base_version", "saved_at"])
      assert.deepEqual(after.prepare("PRAGMA foreign_key_list(draft)").all().map((f) => [f.table, f.on_delete]), [["segment", "CASCADE"]])
      assert.equal(one(after, "SELECT count(*) FROM sqlite_master WHERE name = 'draft_new'"), 0)
    } finally {
      after.close()
    }
  })

  test("version 4 adds a table for the source a paragraph had before another edition's took its place, and touches nothing else", async () => {
    const { path, backupDir } = await fresh()
    await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 3) })
    const parsed = (text: string) => JSON.parse(text) as { tables: { name: string }[]; rows: [string, unknown[]][] }
    const was = parsed(dump(path))
    const done = await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 4) })
    assert.deepEqual({ from: done.from, to: done.to }, { from: 3, to: 4 })
    const is = parsed(dump(path))
    assert.deepEqual(is.tables.map((t) => t.name).filter((name) => !was.tables.some((t) => t.name === name)), ["source_before"])
    assert.deepEqual(is.rows.filter(([name]) => name !== "source_before"), was.rows)
    const after = new DatabaseSync(path)
    try {
      assert.deepEqual(after.prepare("PRAGMA table_info(source_before)").all().map((c) => c.name), ["segment_id", "source_text", "flagged", "seen_at"])
      assert.deepEqual(after.prepare("PRAGMA foreign_key_list(source_before)").all().map((f) => [f.table, f.on_delete]), [["segment", "CASCADE"]])
      // one row a paragraph; flagged is yes or no
      const segment = Number(one(after, "SELECT min(id) FROM segment"))
      after.prepare("INSERT INTO source_before(segment_id, source_text, flagged) VALUES (?, 'as it was', 1)").run(segment)
      assert.throws(() => after.prepare("INSERT INTO source_before(segment_id, source_text, flagged) VALUES (?, 'again', 0)").run(segment), /UNIQUE|PRIMARY/)
      assert.throws(() => after.prepare("INSERT INTO source_before(segment_id, source_text, flagged) VALUES (?, 'x', 2)").run(segment + 1), /CHECK/)
    } finally {
      after.close()
    }
  })

  test("version 5 gives the prototype's comments a kind and whom they are for, and touches nothing else: they are memos of no kind, the translator's own", ofTheRealBook, async () => {
    const { path, backupDir } = await fresh()
    await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 4) })
    const before = new DatabaseSync(path, { readOnly: true })
    const columns = before.prepare("PRAGMA table_info(comment)").all().map((c) => String(c.name))
    const was = before.prepare("SELECT * FROM comment ORDER BY id").all().map((r) => ({ ...r }))
    const others = (text: string) => (JSON.parse(text) as { rows: [string, unknown[]][] }).rows.filter(([name]) => name !== "comment")
    const rest = others(dump(path))
    before.close()
    assert.ok(was.length > 0, "the book has comments from before")
    const done = await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 5) })
    assert.deepEqual({ from: done.from, to: done.to }, { from: 4, to: 5 })
    assert.deepEqual(others(dump(path)), rest)
    const after = new DatabaseSync(path)
    try {
      assert.deepEqual(after.prepare("PRAGMA table_info(comment)").all().map((c) => c.name), [...columns, "kind", "external"])
      assert.deepEqual(after.prepare("SELECT * FROM comment ORDER BY id").all().map((r) => ({ ...r })), was.map((r) => ({ ...r, kind: null, external: 0 })))
      // a kind is one of the three or none; external is yes or no
      const id = Number(was[0]!.id)
      assert.throws(() => after.prepare("UPDATE comment SET kind = 'other' WHERE id = ?").run(id), /CHECK/)
      assert.throws(() => after.prepare("UPDATE comment SET external = 2 WHERE id = ?").run(id), /CHECK/)
      after.prepare("UPDATE comment SET kind = 'wording', external = 1 WHERE id = ?").run(id)
    } finally {
      after.close()
    }
  })

  test("version 7 lays the records' ground: every row is as it was, with room for who wrote, what was declined and which version", ofTheRealBook, async () => {
    const { path, backupDir } = await fresh()
    await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 6) })
    const parsed = (text: string) => JSON.parse(text) as { tables: { name: string }[]; rows: [string, Record<string, unknown>[]][] }
    const was = parsed(dump(path))
    const rowsOf = (book: typeof was, table: string) => book.rows.find(([name]) => name === table)![1]
    assert.ok(rowsOf(was, "segment_version").length > 100 && rowsOf(was, "ops").length > 100 && rowsOf(was, "comment").length > 0, "the book has a history")

    const done = await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 7) })
    assert.deepEqual({ from: done.from, to: done.to }, { from: 6, to: 7 })
    assert.deepEqual(state(path), { version: 7, journal: "wal", integrity: "ok" })
    const is = parsed(dump(path))
    assert.deepEqual(is.tables.map((t) => t.name).filter((name) => !was.tables.some((t) => t.name === name)).sort(), ["agent_decision"])
    assert.deepEqual(rowsOf(is, "agent_decision"), [])
    // nothing from before is filled in
    const added: Record<string, Record<string, null>> = { ops: { conversation_id: null, model: null }, comment: { version: null }, segment_version: { version: null } }
    for (const [name, rows] of was.rows) {
      const more = added[name] ?? {}
      const now = rowsOf(is, name)
      if (name === "segment_version") assert.deepEqual(now.map(({ id, segment_id, target_doc, saved_at, version }) => ({ id, segment_id, target_doc, saved_at, version })), rows.map((r) => ({ ...r, ...more })), name)
      else assert.deepEqual(now, rows.map((r) => ({ ...r, ...more })), name)
    }
    const after = new DatabaseSync(path)
    try {
      after.exec("PRAGMA foreign_keys = ON")
      assert.deepEqual(after.prepare("PRAGMA foreign_key_check").all(), [])
      assert.deepEqual(after.prepare("PRAGMA table_info(segment_version)").all().map((c) => [c.name, c.notnull]), [["id", 0], ["segment_id", 1], ["target_doc", 0], ["version", 0], ["saved_at", 1]])
      assert.deepEqual(after.prepare("PRAGMA foreign_key_list(segment_version)").all().map((f) => f.table), ["segment"])
      assert.equal(one(after, "SELECT count(*) FROM sqlite_master WHERE type = 'index' AND name = 'idx_version_segment' AND tbl_name = 'segment_version'"), 1)
      assert.equal(one(after, "SELECT count(*) FROM sqlite_master WHERE name = 'segment_version_new'"), 0)
      // a translation that was replaced may be none; a decision is one of the four, and one a tool call
      const segment = Number(one(after, "SELECT min(id) FROM segment"))
      after.prepare("INSERT INTO segment_version(segment_id, target_doc, version) VALUES (?, NULL, 3)").run(segment)
      const decide = after.prepare("INSERT INTO agent_decision(tool_use_id, conversation_id, model, tool, decision, asked, input, preview) VALUES (?, 'c', 'm', 'set_translation', ?, 1, '{}', '{}')")
      decide.run("toolu_1", "deny")
      assert.throws(() => decide.run("toolu_1", "allow"), /UNIQUE/)
      assert.throws(() => decide.run("toolu_2", "maybe"), /CHECK/)
    } finally {
      after.close()
    }
  })

  test("version 8 adds a table for work items and touches nothing else; a work item can only be as the plan allows", async () => {
    const { path, backupDir } = await fresh()
    await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 7) })
    const rowsOf = (path: string) => (JSON.parse(dump(path)) as { rows: [string, unknown[]][] }).rows
    const was = rowsOf(path)
    const done = await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 8) })
    assert.deepEqual({ from: done.from, to: done.to }, { from: 7, to: 8 })
    const is = rowsOf(path)
    assert.deepEqual(is.filter(([name]) => name !== "work_item"), was)
    assert.deepEqual(is.find(([name]) => name === "work_item"), ["work_item", []])
    const after = new DatabaseSync(path)
    try {
      after.exec("PRAGMA foreign_keys = ON")
      const chapter = Number(one(after, "SELECT min(id) FROM chapter"))
      const segment = Number(one(after, "SELECT min(id) FROM segment"))
      const add = after.prepare("INSERT INTO work_item(kind, chapter_id, segment_id, week, ord, state, resolution, closed_at) VALUES (?, ?, ?, ?, 1, ?, ?, ?)")
      const at = "2026-12-28 09:00:00"
      add.run("draft", chapter, null, "2026-12-28", "open", null, null)
      add.run("polish", null, segment, null, "canceled", "dropped", at)
      add.run("guide", chapter, null, null, "done", "finished", at)
      const wrong: [string, (string | number | null)[]][] = [
        ["a week is named by its Monday", ["draft", chapter, null, "2026-12-29", "open", null, null]],
        ["it starts at the chapter's beginning or at a paragraph, not both", ["draft", chapter, segment, null, "open", null, null]],
        ["nor neither", ["draft", null, null, null, "open", null, null]],
        ["a guide is the whole chapter's", ["guide", null, segment, null, "open", null, null]],
        ["only a guide is finished", ["draft", chapter, null, null, "done", "finished", at]],
        ["one closed says when", ["draft", chapter, null, null, "canceled", "dropped", null]],
        ["one open has no reason", ["draft", chapter, null, null, "open", "dropped", null]],
      ]
      for (const [why, row] of wrong) assert.throws(() => add.run(...row), /CHECK/, why)
      assert.throws(() => add.run("draft", null, 999_999_999, null, "open", null, null), /FOREIGN KEY/)
    } finally {
      after.close()
    }
  })

  test("version 9 adds a table for the wiki's inbox and touches nothing else; what is in it can only be as the inbox allows", async () => {
    const { path, backupDir } = await fresh()
    await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 8) })
    const rowsOf = (path: string) => (JSON.parse(dump(path)) as { rows: [string, unknown[]][] }).rows
    const was = rowsOf(path)
    const done = await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 9) })
    assert.deepEqual({ from: done.from, to: done.to }, { from: 8, to: 9 })
    const is = rowsOf(path)
    assert.deepEqual(is.filter(([name]) => name !== "wiki_inbox"), was)
    assert.deepEqual(is.find(([name]) => name === "wiki_inbox"), ["wiki_inbox", []])
    const after = new DatabaseSync(path)
    try {
      after.exec("PRAGMA foreign_keys = ON")
      const chapter = Number(one(after, "SELECT min(id) FROM chapter"))
      const segment = Number(one(after, "SELECT min(id) FROM segment"))
      const add = after.prepare("INSERT INTO wiki_inbox(kind, chapter_id, segment_id, src_exact, src_start, src_end, payload, finding_key, state, resolution, closed_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
      const at = "2026-12-28 09:00:00"
      add.run("note", null, segment, "words", 0, 5, null, null, "canceled", "duplicate", at)
      add.run("fact", chapter, null, null, null, null, "{}", "k1", "open", null, null)
      assert.throws(() => add.run("fact", chapter, null, null, null, null, "{}", "k1", "open", null, null), /UNIQUE/, "what Claude found is kept once")
      const wrong: [string, (string | number | null)[]][] = [
        ["of a paragraph or of a chapter, not both", ["fact", chapter, segment, null, null, null, "{}", "k2", "open", null, null]],
        ["a note is on words chosen", ["note", null, segment, null, null, null, null, null, "open", null, null]],
        ["words chosen are where they are", ["note", null, segment, "words", null, null, null, null, "open", null, null]],
        ["a note has nothing Claude found", ["note", null, segment, "words", 0, 5, "{}", null, "open", null, null]],
        ["what Claude found has its key", ["source", chapter, null, null, null, null, "{}", null, "open", null, null]],
        ["one taken is taken or merged", ["note", null, segment, "words", 0, 5, null, null, "done", "dropped", at]],
        ["one left out says when", ["note", null, segment, "words", 0, 5, null, null, "canceled", "dropped", null]],
      ]
      for (const [why, row] of wrong) assert.throws(() => add.run(...row), /CHECK/, why)
    } finally {
      after.close()
    }
  })

  test("version 10 adds a table for what Triage left as it is and touches nothing else; what is in it can only be as Triage allows", async () => {
    const { path, backupDir } = await fresh()
    await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 9) })
    const rowsOf = (path: string) => (JSON.parse(dump(path)) as { rows: [string, unknown[]][] }).rows
    const was = rowsOf(path)
    const done = await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 10) })
    assert.deepEqual({ from: done.from, to: done.to }, { from: 9, to: 10 })
    const is = rowsOf(path)
    assert.deepEqual(is.filter(([name]) => name !== "issue"), was)
    assert.deepEqual(is.find(([name]) => name === "issue"), ["issue", []])
    const after = new DatabaseSync(path)
    try {
      after.exec("PRAGMA foreign_keys = ON")
      const segment = Number(one(after, "SELECT min(id) FROM segment"))
      const add = after.prepare("INSERT INTO issue(kind, segment_id, ref, version, state, resolution, closed_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      const at = "2026-12-28 09:00:00"
      add.run("note", null, "note:37", null, "canceled", "kept", at)
      add.run("check", segment, "term:inspector", 12, "canceled", "kept", at)
      add.run("check", segment, "note:4", null, "open", null, null)
      const wrong: [string, (string | number | null)[]][] = [
        ["a check is of a paragraph", ["check", null, "term:inspector", 12, "canceled", "kept", at]],
        ["a note's place is the note's own", ["note", segment, "note:37", null, "canceled", "kept", at]],
        ["a check left as it is says at which version", ["check", segment, "term:inspector", null, "canceled", "kept", at]],
        ["one open is at none", ["check", segment, "term:inspector", 12, "open", null, null]],
        ["a note is at none", ["note", null, "note:37", 12, "canceled", "kept", at]],
        ["a note is named by its number", ["note", null, "term:inspector", null, "canceled", "kept", at]],
        ["a check by its rule", ["check", segment, "inspector", 12, "canceled", "kept", at]],
        ["one closed is left as it is", ["note", null, "note:37", null, "done", "kept", at]],
        ["and says when", ["note", null, "note:37", null, "canceled", "kept", null]],
        ["one open has no reason", ["note", null, "note:37", null, "open", "kept", null]],
      ]
      for (const [why, row] of wrong) assert.throws(() => add.run(...row), /CHECK/, why)
      assert.throws(() => add.run("check", 999_999_999, "term:inspector", 12, "canceled", "kept", at), /FOREIGN KEY/)
    } finally {
      after.close()
    }
  })

  test("version 11 adds a table for proposals and touches nothing else; what is in it can only be as a proposal may be", async () => {
    const { path, backupDir } = await fresh()
    await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 10) })
    const rowsOf = (path: string) => (JSON.parse(dump(path)) as { rows: [string, unknown[]][] }).rows
    const was = rowsOf(path)
    const done = await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 11) })
    assert.deepEqual({ from: done.from, to: done.to }, { from: 10, to: 11 })
    const is = rowsOf(path)
    assert.deepEqual(is.filter(([name]) => name !== "proposal"), was)
    assert.deepEqual(is.find(([name]) => name === "proposal"), ["proposal", []])
    const after = new DatabaseSync(path)
    try {
      after.exec("PRAGMA foreign_keys = ON")
      const segment = Number(one(after, "SELECT min(id) FROM segment"))
      const add = after.prepare("INSERT INTO proposal(target, segment_id, note_id, term, base_version, before, after, quote, origin, state, resolution, closed_at, result_version) VALUES (?, ?, ?, ?, ?, NULL, 'x', ?, ?, ?, ?, ?, ?)")
      const at = "2026-12-28 09:00:00"
      add.run("translation", segment, null, null, 7, "감찰관", "chat", "done", "edited", at, 9)
      add.run("note", null, 37, null, null, null, "docx", "canceled", "rejected", at, null)
      // a note's number is no key: a translator's note taken away leaves its proposals as they were
      add.run("note", null, 999_999_999, null, null, null, "check", "open", null, null, null)
      // a new note is at words of a paragraph, and is a note once taken; a term is of none
      add.run("new_note", segment, null, null, 7, "등불", "chat", "open", null, null, null)
      add.run("new_note", segment, 41, null, 7, "등불", "chat", "done", "accepted", at, null)
      add.run("term", null, null, "inspector", null, null, "chat", "open", null, null, null)
      const wrong: [string, (string | number | null)[]][] = [
        ["a translation is of a paragraph, at its version", ["translation", null, null, null, 7, null, "chat", "open", null, null, null]],
        ["and says at which", ["translation", segment, null, null, null, null, "chat", "open", null, null, null]],
        ["a note's paragraph is the note's own", ["note", segment, 37, null, 7, null, "chat", "open", null, null, null]],
        ["a note is named", ["note", null, null, null, null, null, "chat", "open", null, null, null]],
        ["a new note is at some words", ["new_note", segment, null, null, 7, null, "chat", "open", null, null, null]],
        ["of a paragraph", ["new_note", null, null, null, null, "등불", "chat", "open", null, null, null]],
        ["it is a note only once taken", ["new_note", segment, 41, null, 7, "등불", "chat", "open", null, null, null]],
        ["and once taken it is one", ["new_note", segment, null, null, 7, "등불", "chat", "done", "accepted", at, null]],
        ["a term is named", ["term", null, null, null, null, null, "chat", "open", null, null, null]],
        ["by some words", ["term", null, null, "", null, null, "chat", "open", null, null, null]],
        ["and is of no paragraph", ["term", segment, null, "inspector", 7, null, "chat", "open", null, null, null]],
        ["nor note", ["term", null, 37, "inspector", null, null, "chat", "open", null, null, null]],
        ["only a term is named so", ["translation", segment, null, "inspector", 7, null, "chat", "open", null, null, null]],
        ["it comes from somewhere known", ["translation", segment, null, null, 7, null, "mail", "open", null, null, null]],
        ["the words it changes are some words", ["translation", segment, null, null, 7, "", "chat", "open", null, null, null]],
        ["a translation taken says the version it made", ["translation", segment, null, null, 7, null, "chat", "done", "accepted", at, null]],
        ["no other does", ["note", null, 37, null, null, null, "chat", "done", "accepted", at, 9]],
        ["one turned down is rejected", ["note", null, 37, null, null, null, "chat", "canceled", "dropped", at, null]],
        ["and says when", ["note", null, 37, null, null, null, "chat", "canceled", "rejected", null, null]],
        ["one open has no reason", ["note", null, 37, null, null, null, "chat", "open", "rejected", null, null]],
      ]
      for (const [why, row] of wrong) assert.throws(() => add.run(...row), /CHECK/, why)
      assert.throws(() => add.run("translation", 999_999_999, null, null, 7, null, "chat", "open", null, null, null), /FOREIGN KEY/)
    } finally {
      after.close()
    }
  })

  test("version 12 lets the editor be who wrote a change and a memo, and nothing else changes: every row under its id, the indexes, the tables' other rules, a reply's memo", ofTheRealBook, async () => {
    const { path, backupDir } = await fresh()
    await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 11) })
    // a memo with a reply, which points at it: both are to come through
    const seed = new DatabaseSync(path)
    const first = Number(one(seed, "SELECT min(id) FROM segment"))
    const asked = Number(seed.prepare("INSERT INTO comment(segment_id, side, body) VALUES (?, 'target', '물음')").run(first).lastInsertRowid)
    seed.prepare("INSERT INTO comment(segment_id, side, body, parent_id) VALUES (?, 'target', '답', ?)").run(first, asked)
    seed.close()
    const rowsOf = (path: string) => (JSON.parse(dump(path)) as { rows: [string, unknown[]][] }).rows
    const objects = (db: DatabaseSync) => db.prepare("SELECT type, name, tbl_name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY type, name").all().map((r) => ({ ...r }))
    const was = rowsOf(path)
    const before = new DatabaseSync(path, { readOnly: true })
    const wasObjects = objects(before)
    const [ops, memos] = [Number(one(before, "SELECT count(*) FROM ops")), Number(one(before, "SELECT count(*) FROM comment"))]
    before.close()
    assert.ok(ops > 100 && memos > 0, "the development copy's own change log and memos")

    const done = await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 12) })
    assert.deepEqual({ from: done.from, to: done.to }, { from: 11, to: 12 })
    assert.deepEqual(rowsOf(path), was, "every row of every table as it was")
    const after = new DatabaseSync(path)
    try {
      after.exec("PRAGMA foreign_keys = ON")
      assert.deepEqual(objects(after), wasObjects, "the same tables and indexes, and none left over")
      assert.equal(Number(one(after, `SELECT count(*) FROM comment WHERE parent_id = ${asked}`)), 1, "the reply came through, at its memo")
      const segment = Number(one(after, "SELECT min(id) FROM segment"))
      // the editor writes now; nobody else new does
      const change = after.prepare("INSERT INTO ops(name, params, inverse_name, inverse_params, segment_ids, actor) VALUES ('x', '{}', 'x', '{}', '[]', ?)")
      change.run("editor")
      assert.throws(() => change.run("robot"), /CHECK/)
      const memo = after.prepare("INSERT INTO comment(segment_id, side, body, author, parent_id) VALUES (?, ?, '말', ?, ?)")
      const editors = Number(memo.run(segment, "target", "editor", null).lastInsertRowid)
      assert.throws(() => memo.run(segment, "target", "robot", null), /CHECK/)
      // the tables' other rules stand
      assert.throws(() => memo.run(segment, "middle", "translator", null), /CHECK/)
      assert.throws(() => after.prepare("INSERT INTO comment(segment_id, side, body, kind) VALUES (?, 'target', '말', 'gossip')").run(segment), /CHECK/)
      // a reply points at its memo, and goes with it
      const reply = Number(memo.run(segment, "target", "translator", editors).lastInsertRowid)
      assert.throws(() => memo.run(segment, "target", "translator", 999_999_999), /FOREIGN KEY/)
      after.prepare("DELETE FROM comment WHERE id = ?").run(editors)
      assert.equal(after.prepare("SELECT 1 FROM comment WHERE id = ?").get(reply), undefined)
    } finally {
      after.close()
    }
  })

  test("a book already migrated is left alone, and no backup is made", async () => {
    const { path, backupDir } = await fresh()
    await migrate(path, { backupDir })
    const once = dump(path)
    const again = await migrate(path, { backupDir })
    assert.deepEqual({ from: again.from, to: again.to, backup: again.backup }, { from: LATEST, to: LATEST, backup: null })
    assert.equal(dump(path), once)
    assert.equal(backups(backupDir).length, 1)
  })

  test("a step that fails leaves the book as it was", async () => {
    const { path, backupDir } = await fresh()
    const before = dump(path)
    const failing: Migration[] = [{ to: 1, name: "fails half way", up(db) { db.exec("INSERT INTO meta(key, value) VALUES ('half', 'done')"); throw new Error("the step broke") } }]
    await assert.rejects(migrate(path, { backupDir, migrations: failing }), /the step broke/)
    assert.deepEqual(state(path), { version: 0, journal: "delete", integrity: "ok" })
    assert.equal(dump(path), before)
    assert.ok(!existsSync(`${path}-wal`) && !existsSync(`${path}-shm`))
  })

  test("a book already in WAL is put back whole when a later step leaves it unsound", ofTheRealBook, async () => {
    const { path, backupDir } = await fresh()
    await migrate(path, { backupDir, migrations: MIGRATIONS.slice(0, 1) })
    const before = dump(path)
    const losing: Migration[] = [MIGRATIONS[0]!, { to: 2, name: "loses a comment", up(db) { db.exec("DELETE FROM comment WHERE id = (SELECT min(id) FROM comment)") } }]
    await assert.rejects(migrate(path, { backupDir, migrations: losing }), /comment/)
    assert.equal(dump(path), before)
    assert.equal(state(path).version, 1)
    assert.equal(state(path).integrity, "ok")
  })

  test("a step that loses rows is caught, and the book is put back from the backup", ofTheRealBook, async () => {
    const { path, backupDir } = await fresh()
    const before = dump(path)
    const losing: Migration[] = [{ to: 1, name: "loses a comment", up(db) { db.exec("DELETE FROM comment WHERE id = (SELECT min(id) FROM comment)") } }]
    await assert.rejects(migrate(path, { backupDir, migrations: losing }), /comment/)
    assert.deepEqual(state(path), { version: 0, journal: "delete", integrity: "ok" })
    assert.equal(dump(path), before)
    assert.equal(backups(backupDir).length, 1, "the backup it was put back from is kept")
  })

  test("a step may say which tables it changes, and only those may change", async () => {
    const { path, backupDir } = await fresh()
    const adding: Migration[] = [{ to: 1, name: "adds a meta row", changes: { meta: 1 }, up(db) { db.exec("INSERT INTO meta(key, value) VALUES ('k', 'v')") } }]
    assert.equal((await migrate(path, { backupDir, migrations: adding })).to, 1)
    const { path: other, backupDir: otherBackups } = await fresh()
    const undeclared: Migration[] = [{ to: 1, name: "adds a meta row unsaid", up(db) { db.exec("INSERT INTO meta(key, value) VALUES ('k', 'v')") } }]
    await assert.rejects(migrate(other, { backupDir: otherBackups, migrations: undeclared }), /meta/)
    assert.equal(state(other).version, 0)
  })

  test("a book from a newer fitz is refused and not touched", async () => {
    const { path, backupDir } = await fresh()
    const db = new DatabaseSync(path)
    db.exec(`PRAGMA user_version = ${LATEST + 1}`)
    db.close()
    const before = dump(path)
    await assert.rejects(migrate(path, { backupDir }), /newer/)
    assert.equal(dump(path), before)
    assert.equal(state(path).version, LATEST + 1)
    assert.equal(backups(backupDir).length, 0)
  })

  test("a database from before paragraph versions is refused and not touched", async () => {
    const path = join(dir, "old.db")
    const db = new DatabaseSync(path)
    db.exec("CREATE TABLE segment (id INTEGER PRIMARY KEY, chapter_id INTEGER, idx INTEGER); CREATE TABLE ops (id INTEGER PRIMARY KEY); CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)")
    db.close()
    const before = dump(path)
    await assert.rejects(migrate(path, { backupDir: join(dir, "old-backups") }), /version/)
    assert.equal(dump(path), before)
    assert.equal(state(path).version, 0)
  })

  test("a missing file is said plainly and not created", async () => {
    const path = join(dir, "missing.db")
    await assert.rejects(migrate(path, { backupDir: join(dir, "missing-backups") }), (e) => e instanceof Error && e.message.includes(path))
    assert.ok(!existsSync(path))
  })

  test("a new, empty book gets a floor of 0", async () => {
    const path = join(dir, "new.db")
    const db = new DatabaseSync(path)
    db.exec(SCHEMA)
    db.exec("INSERT INTO book(id, title, source_pdf) VALUES (1, 'A Book', '/nowhere.pdf')")
    db.close()
    await migrate(path, { backupDir: join(dir, "new-backups") })
    const after = new DatabaseSync(path, { readOnly: true })
    assert.equal(one(after, "SELECT value FROM meta WHERE key = 'undo_floor'"), "0")
    after.close()
  })

  test("the steps go from 1 to the latest without a gap", () => {
    assert.deepEqual(MIGRATIONS.map((m) => m.to), MIGRATIONS.map((_, i) => i + 1))
    assert.equal(LATEST, MIGRATIONS.length)
  })
})
