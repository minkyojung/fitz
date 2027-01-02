// For tests only: throwaway copies of the tests' own copy of the book, dev-data/test/book.db (scripts/test-book.sh).
// That one is taken once from the development copy (dev-data/out/book.db, scripts/dev-data.sh) and then left as it
// is: the development copy is the one the app opens in development, and translating in it would change what a test
// finds. Tests never change dev-data/ — every test makes its own copy of the tests' book, and migrates it if it needs to.
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import { join, resolve } from "node:path"
import { DatabaseSync, backup } from "node:sqlite"

import { migrate } from "./migrate.ts"

const ROOT = resolve(import.meta.dirname, "..")
// FITZ_TEST_DB, not FITZ_DB: in a shell set to run the app on the translator's own book, FITZ_DB would put the tests on it
export const COPY = process.env.FITZ_TEST_DB ?? join(ROOT, "dev-data/test/book.db")
/** Whether the tests have the translator's book. Where they have not — a fresh checkout, CI: its text is never put in
 *  the repository — they run on the demo book (scripts/demo-book.ts, a text in the public domain), and the few that are
 *  of the translator's book itself are skipped, saying so (`ofTheRealBook`). */
export const REAL_BOOK = existsSync(COPY)
if (!REAL_BOOK && process.env.FITZ_TEST_DB) throw new Error(`FITZ_TEST_DB names no book: ${COPY}`)
/** For a test that is of the translator's book itself: `test(name, ofTheRealBook, …)`. */
export const ofTheRealBook = { skip: REAL_BOOK ? false : "of the translator's book, which is not here (dev-data/test/book.db, scripts/test-book.sh)" }
/** The development copy's scanned pages. Tests only read them. */
export const PAGES = process.env.FITZ_PAGES_DIR ?? join(ROOT, "dev-data/out/pages")

/** A copy of the book in `dir` (made if missing): as the prototype left it (version 0), or migrated to this app's version. */
export async function bookCopy(dir: string, as: "prototype" | "migrated"): Promise<{ path: string; backupDir: string }> {
  mkdirSync(dir, { recursive: true })
  const path = join(dir, "book.db")
  const backupDir = join(dir, "backups")
  if (!REAL_BOOK) {
    // the demo book, as an import would have left it. Asked for here and not at the top: the demo book is made with newBook
    const { fillDemo } = await import("../scripts/demo-book.ts")
    prototypeBook(path, fillDemo)
    if (as === "migrated") await migrate(path, { backupDir })
    return { path, backupDir }
  }
  // every test file copies the same book, at the same time: while one rebuilds what WAL shares, the others wait
  const source = new DatabaseSync(COPY, { readOnly: true, timeout: 5000 })
  try {
    await backup(source, path)
  } finally {
    source.close()
  }
  // whatever version the development copy is at, start from the prototype's: the changes this app logged after the
  // undo floor (running it on the copy) are not the prototype's history
  const db = new DatabaseSync(path)
  const floor = db.prepare("SELECT value FROM meta WHERE key = 'undo_floor'").get()?.value
  if (floor !== undefined) db.prepare("DELETE FROM ops WHERE id > ?").run(Number(floor))
  db.exec("DROP TABLE IF EXISTS draft; DROP TABLE IF EXISTS draft_new; DROP TABLE IF EXISTS source_before; DELETE FROM meta WHERE key = 'undo_floor'; PRAGMA journal_mode = DELETE; PRAGMA user_version = 0")
  // the memos' columns (version 5), where the copy was taken from a book this app had opened
  for (const column of ["kind", "external"]) if (db.prepare("PRAGMA table_info(comment)").all().some((c) => c.name === column)) db.exec(`ALTER TABLE comment DROP COLUMN ${column}`)
  db.close()
  if (as === "migrated") await migrate(path, { backupDir })
  return { path, backupDir }
}

/** A book at `path` as the prototype would have left it (version 0): its schema (db/schema.sql) with one book in it
 *  and whatever `fill` adds. */
function prototypeBook(path: string, fill?: (db: DatabaseSync) => void): void {
  const db = new DatabaseSync(path)
  db.exec(readFileSync(join(ROOT, "db/schema.sql"), "utf8"))
  db.exec("INSERT INTO book(id, title, source_pdf) VALUES (1, 'A Book', '/nowhere.pdf')")
  fill?.(db)
  db.close()
}

/** A new book at `path`: the prototype's schema with one book in it and whatever `fill` adds, then migrated to this
 *  app's version — the way any book gets there. */
export async function newBook(path: string, fill?: (db: DatabaseSync) => void): Promise<string> {
  prototypeBook(path, fill)
  await migrate(path, { backupDir: `${path}.backups` })
  return path
}
