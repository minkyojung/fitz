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
    // translator looked at it. The source kept is not a change to the book, never in `ops`; looking at it is a command
    // since 2026-12-26 (server/triage.ts), taken back as any other.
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
  {
    // The book's wiki (shared/wiki.ts, server/wiki.ts): entries — who and what the book is about, named by the glossary's
    // terms that point to them — facts, one Korean sentence each about some of them, and the evidence each rests on: words
    // of a paragraph, of an outside source, or a sum worked out. A fact's evidence is kept in order, and goes with it.
    to: 6,
    name: "the book's wiki",
    changes: { wiki_entry: 0, wiki_source: 0, wiki_fact: 0, wiki_fact_entry: 0, wiki_evidence: 0 },
    up(db) {
      db.exec(`CREATE TABLE wiki_entry (
        id      INTEGER PRIMARY KEY,
        kind    TEXT NOT NULL CHECK (kind IN ('person', 'org', 'place', 'work', 'other', 'event')),
        name    TEXT NOT NULL CHECK (trim(name) <> ''),  -- in Korean
        summary TEXT                                     -- NULL = none yet
      );
      ALTER TABLE glossary ADD COLUMN entry_id INTEGER REFERENCES wiki_entry(id);
      CREATE TABLE wiki_source (
        id              INTEGER PRIMARY KEY,
        tier            INTEGER NOT NULL CHECK (tier IN (1, 2, 3)),  -- a record of the time, a study, an encyclopedia
        title           TEXT NOT NULL,
        publisher       TEXT NOT NULL,
        url             TEXT NOT NULL,
        cites_this_book INTEGER NOT NULL DEFAULT 0 CHECK (cites_this_book IN (0, 1))
      );
      CREATE TABLE wiki_fact (
        id   INTEGER PRIMARY KEY,
        text TEXT NOT NULL CHECK (trim(text) <> ''),       -- one sentence, in Korean
        date TEXT,                                         -- 1899, 1899-03, 1899-03-30; ~ after for "about"; NULL = none
        tags TEXT NOT NULL DEFAULT '[]'                    -- JSON array of shared/wiki.ts FACT_TAGS
      );
      CREATE TABLE wiki_fact_entry (
        fact_id  INTEGER NOT NULL REFERENCES wiki_fact(id) ON DELETE CASCADE,
        entry_id INTEGER NOT NULL REFERENCES wiki_entry(id),
        PRIMARY KEY (fact_id, entry_id)
      );
      CREATE TABLE wiki_evidence (
        id         INTEGER PRIMARY KEY,
        fact_id    INTEGER NOT NULL REFERENCES wiki_fact(id) ON DELETE CASCADE,
        ord        INTEGER NOT NULL,                       -- its place among the fact's evidence
        kind       TEXT NOT NULL CHECK (kind IN ('book', 'source', 'calc')),
        segment_id INTEGER REFERENCES segment(id),         -- book: the paragraph
        source_id  INTEGER REFERENCES wiki_source(id),     -- source: the source
        quote      TEXT,                                   -- book, source: the words, as they are there
        text       TEXT,                                   -- calc: the sum
        CHECK ((kind = 'book' AND segment_id IS NOT NULL AND quote IS NOT NULL AND source_id IS NULL AND text IS NULL)
            OR (kind = 'source' AND source_id IS NOT NULL AND quote IS NOT NULL AND segment_id IS NULL AND text IS NULL)
            OR (kind = 'calc' AND text IS NOT NULL AND segment_id IS NULL AND source_id IS NULL AND quote IS NULL))
      );
      CREATE INDEX wiki_evidence_fact ON wiki_evidence(fact_id);
      CREATE INDEX wiki_evidence_segment ON wiki_evidence(segment_id);`)
    },
  },
  {
    // What the records to come rest on (docs/records.md): which conversation and model made each of Claude's changes;
    // what the translator answered each write Claude asked to make, declined ones too, with the words proposed; the
    // version of its paragraph a memo was last settled at; and, on each translation that was replaced, the version its
    // paragraph had then — with a row for "none yet" where a first translation is written — so that a version finds the
    // translation of its time. SQLite cannot take NOT NULL off a column: the table is made anew, its rows as they were.
    // Nothing from before is filled in: it would be a guess.
    to: 7,
    name: "the records' ground",
    changes: { agent_decision: 0 },
    up(db) {
      db.exec(`ALTER TABLE ops ADD COLUMN conversation_id TEXT;  -- Claude's change: agent_conversation.id
      ALTER TABLE ops ADD COLUMN model TEXT;                      -- Claude's change: the model the conversation ran at then
      CREATE TABLE agent_decision (
        id              INTEGER PRIMARY KEY,
        tool_use_id     TEXT NOT NULL UNIQUE,   -- the tool call: ops.tool_use_id of the change, where one was made
        conversation_id TEXT NOT NULL,
        model           TEXT NOT NULL,
        tool            TEXT NOT NULL,
        decision        TEXT NOT NULL CHECK (decision IN ('allow', 'always', 'deny', 'cancelled')),
        asked           INTEGER NOT NULL CHECK (asked IN (0, 1)),  -- 0 = made unasked, under an earlier "always" for the tool
        input           TEXT NOT NULL,          -- the tool call's arguments, as Claude sent them (JSON)
        preview         TEXT NOT NULL,          -- what the card showed (JSON, shared/live-protocol.ts WritePreview)
        segment_id      INTEGER,                -- the paragraph, as it was numbered then: no key, a record of what was
        base_version    INTEGER,                -- its version when the write was worked out
        decided_at      TEXT NOT NULL DEFAULT (datetime('now'))
      );
      ALTER TABLE comment ADD COLUMN version INTEGER;             -- NULL = from before
      CREATE TABLE segment_version_new (
        id          INTEGER PRIMARY KEY,
        segment_id  INTEGER NOT NULL REFERENCES segment(id),
        target_doc  TEXT,                       -- the translation that was replaced; NULL = there was none yet
        version     INTEGER,                    -- the paragraph's version when it was replaced; NULL = from before
        saved_at    TEXT NOT NULL DEFAULT (datetime('now'))
      );
      INSERT INTO segment_version_new(id, segment_id, target_doc, saved_at) SELECT id, segment_id, target_doc, saved_at FROM segment_version;
      DROP TABLE segment_version;
      ALTER TABLE segment_version_new RENAME TO segment_version;
      CREATE INDEX idx_version_segment ON segment_version(segment_id, saved_at);`)
    },
  },
  {
    // The plan to the deadline (docs/cycles.md §2): work items the translator puts in weeks — a chapter's first
    // translation, its polish, its guide for readers — each from a paragraph on, its cut point. Its end is not kept: it is
    // where the next item of its chapter and kind starts, so that one paragraph column goes with a split and a merge
    // (docs/states.md §5). Its chapter is kept only where it starts at the chapter's beginning; otherwise it is its first
    // paragraph's, which may move. Never deleted: one taken out of the plan is dropped (docs/states.md §4).
    to: 8,
    name: "work items",
    changes: { work_item: 0 },
    up(db) {
      db.exec(`CREATE TABLE work_item (
        id         INTEGER PRIMARY KEY,
        kind       TEXT NOT NULL CHECK (kind IN ('draft', 'polish', 'guide')),
        chapter_id INTEGER REFERENCES chapter(id),  -- where it starts at the chapter's beginning
        segment_id INTEGER REFERENCES segment(id),  -- otherwise the paragraph it starts at
        week       TEXT CHECK (week IS NULL OR (date(week) IS week AND strftime('%w', week) = '1')),  -- its Monday; NULL = none yet
        ord        REAL NOT NULL,                   -- its place in its week
        state      TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'done', 'canceled')),
        resolution TEXT,
        closed_at  TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        CHECK ((chapter_id IS NULL) <> (segment_id IS NULL)),
        CHECK (kind <> 'guide' OR segment_id IS NULL),  -- a guide is the whole chapter's
        CHECK ((state = 'open' AND resolution IS NULL AND closed_at IS NULL)
            OR (state = 'done' AND kind = 'guide' AND resolution = 'finished' AND closed_at IS NOT NULL)
            OR (state = 'canceled' AND resolution = 'dropped' AND closed_at IS NOT NULL))
      );
      CREATE INDEX work_item_segment ON work_item(segment_id);`)
    },
  },
  {
    // The wiki's inbox (docs/wiki-inbox.md): what is to tell readers, gathered while translating, before it is in the
    // wiki — the translator's notes on words of the source, and the facts and sources Claude found. Kept apart from the
    // memos, which are how to put the words. A note is on words chosen, anchored as a memo is; what Claude found is kept
    // once, by its key. Never deleted: one left out is dropped (docs/states.md §4).
    to: 9,
    name: "the wiki's inbox",
    changes: { wiki_inbox: 0 },
    up(db) {
      db.exec(`CREATE TABLE wiki_inbox (
        id          INTEGER PRIMARY KEY,
        kind        TEXT NOT NULL CHECK (kind IN ('note', 'fact', 'source')),
        chapter_id  INTEGER REFERENCES chapter(id),   -- where it is of a chapter and of no paragraph
        segment_id  INTEGER REFERENCES segment(id),   -- otherwise its paragraph
        src_exact   TEXT,                             -- the words chosen in the source, anchored as a memo is
        src_prefix  TEXT,
        src_suffix  TEXT,
        src_start   INTEGER,
        src_end     INTEGER,
        version     INTEGER,                          -- its paragraph's version then
        body        TEXT NOT NULL DEFAULT '',         -- the translator's line
        payload     TEXT,                             -- fact, source: what Claude found (JSON, shared/wiki.ts)
        parent_id   INTEGER REFERENCES wiki_inbox(id),  -- what Claude's finding was looked for from
        finding_key TEXT UNIQUE,                      -- fact, source: what it is, so that it is kept once
        state       TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'done', 'canceled')),
        resolution  TEXT,
        closed_at   TEXT,
        fact_id     INTEGER REFERENCES wiki_fact(id),   -- taken: the fact it became or was merged into (who or what it is
                                                        -- about is that fact's)
        created_at  TEXT NOT NULL DEFAULT (datetime('now')),
        CHECK ((chapter_id IS NULL) <> (segment_id IS NULL)),
        CHECK ((src_exact IS NULL) = (src_start IS NULL) AND (src_start IS NULL) = (src_end IS NULL)),
        CHECK (kind <> 'note' OR src_exact IS NOT NULL),  -- a note is on words chosen
        CHECK ((kind = 'note') = (payload IS NULL) AND (kind = 'note') = (finding_key IS NULL)),
        CHECK ((state = 'open' AND resolution IS NULL AND closed_at IS NULL)
            OR (state = 'done' AND resolution IN ('taken', 'merged') AND closed_at IS NOT NULL)
            OR (state = 'canceled' AND resolution IN ('dropped', 'duplicate') AND closed_at IS NOT NULL))
      );
      CREATE INDEX wiki_inbox_segment ON wiki_inbox(segment_id);`)
    },
  },
  {
    // Triage (docs/triage.md §3): what came into the book is read where it is, and only what the translator did with it
    // in the list is kept here — left as it is. A check's result is kept at its paragraph's version: the same thing found
    // again in the paragraph changed is open again. An author's note is its own: where it is, is the note's. Never
    // deleted: one opened again is open (docs/states.md §4).
    to: 10,
    name: "what Triage left as it is",
    changes: { issue: 0 },
    up(db) {
      db.exec(`CREATE TABLE issue (
        id         INTEGER PRIMARY KEY,
        kind       TEXT NOT NULL CHECK (kind IN ('note', 'check')),
        segment_id INTEGER REFERENCES segment(id),  -- a check's paragraph; an author's note's is the note's own
        ref        TEXT NOT NULL,                   -- what it is, of its kind: note:37, term:inspector
        version    INTEGER,                         -- a check left as it is: its paragraph's version then
        state      TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'done', 'canceled')),
        resolution TEXT,
        closed_at  TEXT,
        created_at TEXT NOT NULL DEFAULT (datetime('now')),
        CHECK ((kind = 'check') = (segment_id IS NOT NULL)),
        CHECK ((version IS NOT NULL) = (kind = 'check' AND state = 'canceled')),
        CHECK (ref GLOB 'note:[1-9]*' OR (kind = 'check' AND ref GLOB 'term:?*')),
        CHECK ((state = 'open' AND resolution IS NULL AND closed_at IS NULL)
            OR (state = 'canceled' AND resolution = 'kept' AND closed_at IS NOT NULL))
      );
      CREATE INDEX issue_segment ON issue(segment_id);`)
    },
  },
  {
    // Proposals (docs/proposals.md §4): what anyone but the translator writes is not the book's until the translator takes
    // it. A proposal is one thing written whole — a paragraph's translation over the version it was proposed at, a note's
    // text, a new note at some words of a translation, a glossary term's entry — with what was there then, so that what
    // was proposed and what was taken stay apart. Who proposed it is in `ops`, as for any change. A note's paragraph is
    // the note's own; a note is named by its number, which is never used again, and a translator's note taken away leaves
    // its proposals as they were. Never deleted: one turned down is rejected. (Changed on 2026-12-26, before any book
    // reached this version: a new note and a glossary term were added to what may be proposed.)
    to: 11,
    name: "proposals",
    changes: { proposal: 0 },
    up(db) {
      db.exec(`CREATE TABLE proposal (
        id             INTEGER PRIMARY KEY,
        target         TEXT NOT NULL CHECK (target IN ('translation', 'note', 'new_note', 'term')),
        segment_id     INTEGER REFERENCES segment(id),  -- a translation's paragraph, or the one a new note is to be in
        note_id        INTEGER,                         -- a note's number: the note whose text it is; a new note's, taken
        term           TEXT,                            -- a glossary term's: the term
        base_version   INTEGER,                         -- a translation's, a new note's: the paragraph's version it was
                                                        -- proposed at
        before         TEXT,                            -- what was there then: a translation as its document (JSON), a
                                                        -- note as its text, a term's entry (JSON); NULL = none
        after          TEXT NOT NULL,                   -- what is proposed, whole, as \`before\` is; a new note's text
        quote          TEXT,                            -- the words a proposal of some words changes, to show them; the
                                                        -- words a new note is at. NULL = the whole text
        why            TEXT,                            -- why, in a line
        origin         TEXT NOT NULL CHECK (origin IN ('chat', 'draft', 'check', 'docx')),
        state          TEXT NOT NULL DEFAULT 'open' CHECK (state IN ('open', 'done', 'canceled')),
        resolution     TEXT,
        closed_at      TEXT,
        result_version INTEGER,                         -- a translation taken: the paragraph's version it made
        created_at     TEXT NOT NULL DEFAULT (datetime('now')),
        CHECK ((target IN ('translation', 'new_note')) = (segment_id IS NOT NULL) AND (segment_id IS NOT NULL) = (base_version IS NOT NULL)),
        CHECK (CASE target WHEN 'note' THEN note_id IS NOT NULL WHEN 'new_note' THEN (note_id IS NOT NULL) = (state = 'done') ELSE note_id IS NULL END),
        CHECK ((target = 'term') = (term IS NOT NULL) AND (term IS NULL OR term <> '')),
        CHECK (target <> 'new_note' OR quote IS NOT NULL),
        CHECK (quote IS NULL OR quote <> ''),
        CHECK ((result_version IS NOT NULL) = (target = 'translation' AND state = 'done')),
        CHECK ((state = 'open' AND resolution IS NULL AND closed_at IS NULL)
            OR (state = 'done' AND resolution IN ('accepted', 'edited') AND closed_at IS NOT NULL)
            OR (state = 'canceled' AND resolution = 'rejected' AND closed_at IS NOT NULL))
      );
      CREATE INDEX proposal_segment ON proposal(segment_id);
      CREATE INDEX proposal_note ON proposal(note_id);`)
    },
  },
  {
    // The editor is a writer (docs/proposals.md §4, §5): what comes back from them in Word is theirs, kept so — in the
    // change log (`ops.actor`) and on memos (`comment.author`). SQLite cannot change a CHECK, so each of the two tables is
    // made again — from its own CREATE statement as this book has it (the prototype added columns as it went, so books
    // differ), with only that CHECK widened — its rows copied under their ids, its indexes and triggers made again.
    to: 12,
    name: "the editor as a writer",
    up(db) {
      letTheEditorWrite(db, "ops", "actor")
      letTheEditorWrite(db, "comment", "author")
    },
  },
]

/** Let the editor be the writer named in `column` of `table`: the table made again from its own CREATE statement with
 *  only the CHECK of that column widened. The old table is renamed first: renamed, a memo's reply points at the old
 *  table's memos, and taking the old table away takes nothing from the new. */
function letTheEditorWrite(db: DatabaseSync, table: "ops" | "comment", column: "actor" | "author") {
  const sql = String(one(db, `SELECT sql FROM sqlite_master WHERE type = 'table' AND name = '${table}'`))
  const check = new RegExp(`CHECK\\s*\\(\\s*${column}\\s+IN\\s*\\(\\s*'translator'\\s*,\\s*'agent'\\s*\\)\\s*\\)`, "g")
  if (sql.match(check)?.length !== 1) throw new Error(`${table}.${column} is not as this app knows it: its CHECK of who wrote was not found once`)
  const beside = db.prepare("SELECT sql FROM sqlite_master WHERE tbl_name = ? AND type IN ('index', 'trigger') AND sql IS NOT NULL ORDER BY type, name").all(table).map((r) => String(r.sql))
  const old = `${table}_before_the_editor`
  db.exec(`ALTER TABLE ${table} RENAME TO ${old}`)
  db.exec(sql.replace(check, `CHECK (${column} IN ('translator', 'agent', 'editor'))`))
  db.exec(`INSERT INTO ${table} SELECT * FROM ${old}`)
  db.exec(`DROP TABLE ${old}`)
  for (const made of beside) db.exec(made)
}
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
