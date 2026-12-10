// Bringing a book's database up to the version this app writes. Run before the book is opened, every time.
//
// The order is: back up → run the steps → check → on any doubt, put the backup back. A book that cannot be brought
// up is left exactly as it was found (docs/data-contract.md). `PRAGMA user_version` is the book's version;
// the prototype's books are 0.
import { copyFileSync, existsSync, rmSync } from "node:fs"
import { basename } from "node:path"
import { DatabaseSync } from "node:sqlite"

import { freePath, keepCopy, one, stamp, tableCounts, unsound } from "./backup.ts"

export interface Migration {
  /** The version the book has once this step is done. */
  to: number
  name: string
  /** Tables whose row count this step changes, and by how much. Any other change in a count is taken for damage. */
  changes?: Record<string, number>
  /** Runs inside a transaction; throwing undoes it. */
  up(db: DatabaseSync): void
}

export const MIGRATIONS: Migration[] = [
  {
    // Changes made before this app are history only: undo, redo and Claude's rewind look at changes after this one
    // (the translator's decision, data contract §5). Taken at the moment of moving, since the prototype may still add some.
    to: 1,
    name: "the undo floor",
    changes: { meta: 1 },
    up(db) {
      db.exec("INSERT INTO meta(key, value) VALUES ('undo_floor', (SELECT CAST(coalesce(max(id), 0) AS TEXT) FROM ops))")
    },
  },
  {
    // What is being typed into a translation, kept so that a crash or a refused save loses nothing (one per
    // paragraph). Not a change to the book: never in `ops`, never undone.
    to: 2,
    name: "drafts",
    changes: { draft: 0 },
    up(db) {
      db.exec(`CREATE TABLE draft (
        segment_id   INTEGER PRIMARY KEY REFERENCES segment(id) ON DELETE CASCADE,
        target_doc   TEXT NOT NULL,     -- ProseMirror JSON, as segment.target_doc
        base_version INTEGER NOT NULL,  -- segment.version when the edit began
        saved_at     TEXT NOT NULL DEFAULT (datetime('now'))
      )`)
    },
  },
  {
    // Drafts of the source too (the review screen edits it): one per paragraph and side. SQLite cannot change a
    // table's key, so the table is made anew; the translation drafts there are moved over as they are.
    to: 3,
    name: "drafts of either side",
    up(db) {
      db.exec(`CREATE TABLE draft_new (
        segment_id   INTEGER NOT NULL REFERENCES segment(id) ON DELETE CASCADE,
        side         TEXT NOT NULL CHECK (side IN ('source', 'target')),
        doc          TEXT NOT NULL,     -- ProseMirror JSON, as segment.source_doc / target_doc
        base_version INTEGER NOT NULL,  -- segment.version when the edit began
        saved_at     TEXT NOT NULL DEFAULT (datetime('now')),
        PRIMARY KEY (segment_id, side)
      );
      INSERT INTO draft_new(segment_id, side, doc, base_version, saved_at) SELECT segment_id, 'target', target_doc, base_version, saved_at FROM draft;
      DROP TABLE draft;
      ALTER TABLE draft_new RENAME TO draft;`)
    },
  },
  {
    // The source a paragraph had before another edition of the book took its place (server/resync): the book began
    // from a scan of an uncorrected proof, and moved to the publisher's final PDF. Kept so that what changed under a
    // translation can be shown. `flagged`: the words changed and the paragraph was translated; `seen_at`: when the
    // translator looked at it. Not a change to the book: never in `ops`, never undone.
    to: 4,
    name: "the source before another edition",
    changes: { source_before: 0 },
    up(db) {
      db.exec(`CREATE TABLE source_before (
        segment_id  INTEGER PRIMARY KEY REFERENCES segment(id) ON DELETE CASCADE,
        source_text TEXT NOT NULL,     -- segment.source_text as it was
        flagged     INTEGER NOT NULL CHECK (flagged IN (0, 1)),
        seen_at     TEXT               -- NULL = not looked at yet
      )`)
    },
  },
  {
    // Translation memos (docs/understanding.md §2.2): what the translator notes of some words of the source or the
    // translation, for themselves or for the editor. They are the prototype's comments, kept in its table (merging,
    // splitting and another edition's source move its rows already): two columns more. A comment from before has no
    // kind until it is given one, and is the translator's own (external 0); `resolved` is its status, done.
    to: 5,
    name: "translation memos",
    up(db) {
      db.exec(`ALTER TABLE comment ADD COLUMN kind TEXT CHECK (kind IN ('meaning', 'fact', 'wording'));
      ALTER TABLE comment ADD COLUMN external INTEGER NOT NULL DEFAULT 0 CHECK (external IN (0, 1))`)
    },
  },
]
export const LATEST = MIGRATIONS.length

export interface Migrated {
  from: number
  to: number
  /** The backup made before the steps ran; null when there was nothing to do. */
  backup: string | null
}

export async function migrate(
  path: string,
  { backupDir, migrations = MIGRATIONS, now = new Date() }: { backupDir: string; migrations?: Migration[]; now?: Date },
): Promise<Migrated> {
  if (!existsSync(path)) throw new Error(`no book database at ${path}`)
  const latest = migrations.length
  let db = new DatabaseSync(path)
  try {
    db.exec("PRAGMA foreign_keys = ON")
    const from = Number(one(db, "PRAGMA user_version"))
    if (from > latest) throw new Error(`${path} was made by a newer fitz (book version ${from}; this app knows up to ${latest})`)
    // a database from before paragraph versions has no guard against one writer overwriting another
    if (!db.prepare("PRAGMA table_info(segment)").all().some((c) => c.name === "version"))
      throw new Error(`${path} has no paragraph versions (segment.version)`)
    if (from === latest) return { from, to: latest, backup: null }

    // 1. back up, and make sure the backup holds what the book holds
    const kept = freePath(backupDir, `${basename(path, ".db")}.v${from}.${stamp(now)}`)
    await keepCopy(db, kept)
    const before = tableCounts(db)

    // 2. the steps, each in a transaction of its own with its version
    const expected = new Map(before)
    for (const step of migrations.slice(from)) {
      db.exec("BEGIN IMMEDIATE")
      try {
        step.up(db)
        db.exec(`PRAGMA user_version = ${step.to}`)
        db.exec("COMMIT")
      } catch (e) {
        db.exec("ROLLBACK")
        throw new Error(`migrating ${path} to version ${step.to} (${step.name}) failed: ${e instanceof Error ? e.message : String(e)}`, { cause: e })
      }
      for (const [table, by] of Object.entries(step.changes ?? {})) expected.set(table, (expected.get(table) ?? 0) + by)
    }

    // 3. check; on any doubt the backup goes back, and the book is as it was found
    const restore = (why: string): never => {
      db.close()
      for (const beside of ["-wal", "-shm", "-journal"]) rmSync(path + beside, { force: true })
      copyFileSync(kept, path)
      db = new DatabaseSync(path)
      throw new Error(`migrating ${path} left it unsound (${why}); it was put back from ${kept}`)
    }
    const why = unsound(db, expected)
    if (why) restore(why)
    if (Number(one(db, "PRAGMA user_version")) !== latest) restore(`its version is ${one(db, "PRAGMA user_version")}, not ${latest}`)
    // readers and the writer do not block each other in WAL; kept in the file from here on (data contract §1)
    const journal = one(db, "PRAGMA journal_mode = WAL")
    if (journal !== "wal") restore(`its journal mode is ${journal}, not wal`)

    return { from, to: latest, backup: kept }
  } finally {
    db.close()
  }
}
