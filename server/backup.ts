// Copies of a book kept against its loss, and what tells a sound database from a damaged one.
//
// A copy is made with SQLite's own backup, made one file, and checked before it is trusted: a backup of a WAL book is
// itself in WAL mode and may hold part of itself in a -wal file beside it, and putting a copy back is a plain copy of
// one file (docs/data-contract.md §1).
import { existsSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import { DatabaseSync, backup } from "node:sqlite"

export const one = (db: DatabaseSync, sql: string) => Object.values(db.prepare(sql).get() ?? {})[0]
export const tableCounts = (db: DatabaseSync): Map<string, number> =>
  new Map(
    db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()
      .map((t) => [String(t.name), Number(one(db, `SELECT count(*) FROM "${String(t.name)}"`))]),
  )

/** Why the database is not sound, or null if it is. */
export function unsound(db: DatabaseSync, expected: Map<string, number>): string | null {
  const integrity = one(db, "PRAGMA integrity_check")
  if (integrity !== "ok") return `integrity check: ${integrity}`
  const orphans = db.prepare("PRAGMA foreign_key_check").all()
  if (orphans.length) return `${orphans.length} row(s) point at rows that are not there (first in table ${orphans[0]?.table})`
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
