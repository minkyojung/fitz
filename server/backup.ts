// Copies of a book kept against its loss, and what tells a sound database from a damaged one.
//
// A copy is made with SQLite's own backup, made one file, and checked before it is trusted: a backup of a WAL book is
// itself in WAL mode and may hold part of itself in a -wal file beside it, and putting a copy back is a plain copy of
// one file (docs/data-contract.md §1).
import { existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs"
import { basename, join } from "node:path"
import { DatabaseSync, backup } from "node:sqlite"

/** How many days' copies are kept: the copy of a day the app was not opened is not made, and does not count. */
const DAYS = 14

export const one = (db: DatabaseSync, sql: string) => Object.values(db.prepare(sql).get() ?? {})[0]
export const tableCounts = (db: DatabaseSync): Map<string, number> =>
  new Map(
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
      .map((t) => [String(t.name), Number(one(db, `SELECT count(*) FROM "${String(t.name)}"`))]),
  )

/** What is damaged in the database, or null if nothing is: its integrity, and rows pointing at rows not there. */
function damage(db: DatabaseSync): string | null {
  const integrity = one(db, "PRAGMA integrity_check")
  if (integrity !== "ok") return `integrity check: ${integrity}`
  const orphans = db.prepare("PRAGMA foreign_key_check").all()
  if (orphans.length) return `${orphans.length} row(s) point at rows that are not there (first in table ${orphans[0]?.table})`
  return null
}

/** Why the database is not sound, or null if it is: damaged, or not holding the rows `expected` (each table's count). */
export function unsound(db: DatabaseSync, expected: Map<string, number>): string | null {
  const damaged = damage(db)
  if (damaged) return damaged
  const counts = tableCounts(db)
  for (const [table, want] of expected) {
    const got = counts.get(table)
    if (got !== want) return `table ${table} has ${got ?? "no"} rows, expected ${want}`
  }
  for (const table of counts.keys()) if (!expected.has(table)) return `table ${table} appeared`
  return null
}

export const stamp = (d: Date) => {
  const p = (n: number) => String(n).padStart(2, "0")
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`
}

/** A path in `dir` for a copy called `name`, taken by nothing yet: `name.db`, else `name-2.db`, `name-3.db`… The folder
 *  is made if it is not there. */
export function freePath(dir: string, name: string): string {
  mkdirSync(dir, { recursive: true })
  let path = join(dir, `${name}.db`)
  for (let i = 2; existsSync(path); i++) path = join(dir, `${name}-${i}.db`)
  return path
}

/** Copy the book `db` holds to `to`, one file, and make sure the copy holds what the book holds. Throws, saying why,
 *  when it does not; the book is not touched either way. */
export async function keepCopy(db: DatabaseSync, to: string): Promise<void> {
  await backup(db, to)
  const whole = new DatabaseSync(to)
  try {
    const mode = one(whole, "PRAGMA journal_mode = DELETE")
    if (mode !== "delete") throw new Error(`the backup at ${to} could not be made one file (journal mode ${mode}); the book was not touched`)
  } finally {
    whole.close()
  }
  const copy = new DatabaseSync(to, { readOnly: true })
  try {
    const why = unsound(copy, tableCounts(db))
    if (why) throw new Error(`the backup at ${to} is not sound (${why}); the book was not touched`)
  } finally {
    copy.close()
  }
}

const dayOf = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`

/** A copy of the book at `path` a day, in `dir`, while the book is open: `<name>.<YYYY-MM-DD>.db`, the day's copy taking
 *  the place of the one before it. A copy is written beside its place and put there only once it is found sound, so a
 *  bad one never takes the place of a good one; then only the last `days` days are kept. Nothing else in `dir` is
 *  touched, but for what a launch that died left half made.
 *
 *  It reads with a connection of its own, in one read transaction (the book in WAL, nothing waits for it): what is
 *  written meanwhile is not half in the copy. `take` makes a copy only if the book changed since the last one
 *  (`PRAGMA data_version`), unless told `always`; copies are taken one at a time. */
export function dailyBackups(path: string, dir: string, { days = DAYS, now = () => new Date() }: { days?: number; now?: () => Date } = {}) {
  const name = basename(path, ".db")
  const isCopy = new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\.\\d{4}-\\d{2}-\\d{2}\\.db$`)
  // the book is open in the writer too: while it rebuilds what WAL shares, wait for it rather than miss the day's copy
  const db = new DatabaseSync(path, { readOnly: true, timeout: 5000 })
  /** The book's data_version when its last copy was taken. */
  let taken: unknown = null
  let queue: Promise<unknown> = Promise.resolve()

  async function takeNow(always: boolean): Promise<string | null> {
    const version = one(db, "PRAGMA data_version")
    if (!always && version === taken) return null
    mkdirSync(dir, { recursive: true })
    for (const file of readdirSync(dir)) if (/\.partial(-journal)?$/.test(file)) rmSync(join(dir, file), { force: true })
    const to = join(dir, `${name}.${dayOf(now())}.db`)
    const partial = `${to}.partial`
    db.exec("BEGIN")
    try {
      one(db, "SELECT count(*) FROM sqlite_master") // the moment the copy is of
      await keepCopy(db, partial)
    } catch (e) {
      rmSync(partial, { force: true })
      throw e
    } finally {
      db.exec("COMMIT")
    }
    renameSync(partial, to)
    taken = version
    for (const old of readdirSync(dir).filter((file) => isCopy.test(file)).sort().slice(0, -days)) rmSync(join(dir, old))
    return to
  }

  return {
    /** Take the day's copy; the path it was kept at, or null when the book had not changed. */
    take({ always = false }: { always?: boolean } = {}): Promise<string | null> {
      const next = queue.then(() => takeNow(always))
      queue = next.catch(() => {})
      return next
    },
    close(): void {
      db.close()
    },
  }
}

/** Why the database cannot take a book's place, or null if it can: a fitz book (its paragraphs have versions), of book
 *  version `latest` or before, not damaged. */
function judge(copy: DatabaseSync, latest: number): string | null {
  if (!copy.prepare("PRAGMA table_info(segment)").all().some((c) => c.name === "version")) return "it is not a fitz book (it has no paragraphs with versions)"
  const version = Number(one(copy, "PRAGMA user_version"))
  if (version > latest) return `it was made by a newer fitz (book version ${version}; this app knows up to ${latest})`
  const damaged = damage(copy)
  return damaged ? `it is damaged (${damaged})` : null
}

/** Put the copy at `from` in the place of the book at `path`, before the book is opened. The copy is judged first — a
 *  fitz book, of this app's book version `latest` or before (it is migrated as it is opened), not damaged — and nothing
 *  is moved unless it passes. It is copied as SQLite reads it, what lies in a -wal beside it included, to one file laid
 *  beside the book; only then is the book moved aside. The book as it was is not deleted: it is renamed, with whatever
 *  lies beside it, into `backupDir` as <name>.before-restore.<stamp>.db. `kept` is where, or null when there was no
 *  book. The copy itself stays where it was. */
export async function restoreBook(path: string, from: string, { backupDir, latest, now = new Date() }: { backupDir: string; latest: number; now?: Date }): Promise<{ kept: string | null }> {
  if (!existsSync(from)) throw new Error(`no file at ${from}`)
  const staged = `${path}.restoring`
  let copy: DatabaseSync | null = null
  try {
    let why: string | null
    try {
      copy = new DatabaseSync(from, { readOnly: true })
      why = judge(copy, latest)
    } catch (e) {
      why = `it cannot be read as a book (${e instanceof Error ? e.message : String(e)})`
    }
    if (why) throw new Error(`${from} cannot be put back: ${why}`)
    rmSync(staged, { force: true })
    await keepCopy(copy!, staged)
  } catch (e) {
    rmSync(staged, { force: true })
    throw e
  } finally {
    copy?.close()
  }

  const present = ["", "-wal", "-shm", "-journal"].filter((beside) => existsSync(path + beside))
  const kept = present.length ? freePath(backupDir, `${basename(path, ".db")}.before-restore.${stamp(now)}`) : null
  for (const beside of present) renameSync(path + beside, kept + beside)
  renameSync(staged, path)
  return { kept }
}
