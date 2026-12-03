// Move the translator's book from the prototype into this app, at its final edition: once, by hand, with the app and the
// prototype closed. Rehearse it first, into a folder of no account; then into the book's own place.
//
//   node scripts/move-book.ts <prototype out folder> <import folder> <to folder>
//
// <prototype out folder> holds the book as the prototype left it (book.db, pages/) and is only read — never written,
// moved or deleted: going back to the prototype stays possible. <import folder> holds the final edition's import
// (book.db, pages/; docs/resync.md). <to folder> must not exist yet: nothing is written over.
//
// The book is copied with SQLite's own backup and its pages cloned; then brought to this app's version and moved to the
// final edition by scripts/resync.ts — backed up before each, put back if anything is in doubt. What must not change is
// checked after: every translation, letter for letter, the notes, comments, glossary, edit log and conversations; and
// the prototype's book, byte for byte.
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join, resolve } from "node:path"
import { DatabaseSync, backup } from "node:sqlite"

const [fromArg, importArg, toArg] = process.argv.slice(2)
if (!fromArg || !importArg || !toArg) {
  console.error("usage: node scripts/move-book.ts <prototype out folder> <import folder> <to folder>")
  process.exit(2)
}
const from = resolve(fromArg)
const to = resolve(toArg)
const source = join(from, "book.db")
const book = join(to, "book.db")
const fail = (why: string): never => {
  console.error(`not moved: ${why}`)
  process.exit(1)
}
for (const needed of [source, join(from, "pages"), join(resolve(importArg), "book.db"), join(resolve(importArg), "pages")]) if (!existsSync(needed)) fail(`nothing at ${needed}`)
if (existsSync(to)) fail(`${to} is there already; nothing is written over`)

// the prototype's book has one writer: none may have it open now
let holders = ""
try {
  holders = execFileSync("lsof", ["-t", source], { encoding: "utf8" }).trim()
} catch {
  // lsof exits with 1 when no process has the file open
}
if (holders) fail(`${source} is open (process ${holders.split("\n").join(", ")}): close the prototype first`)

const sha = (path: string) => createHash("sha256").update(readFileSync(path)).digest("hex")
const one = (db: DatabaseSync, sql: string, ...args: (string | number)[]) => Object.values(db.prepare(sql).get(...args) ?? {})[0]
const counts = (db: DatabaseSync) => Object.fromEntries(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((t) => [String(t.name), Number(one(db, `SELECT count(*) FROM "${String(t.name)}"`))]))
const translations = (db: DatabaseSync) => new Map(db.prepare("SELECT id, target_doc FROM segment WHERE target_doc IS NOT NULL ORDER BY id").all().map((r) => [Number(r.id), String(r.target_doc)]))

// 1. the prototype's book as it is, read only
const sourceSha = sha(source)
const sourceMtime = statSync(source).mtimeMs
const was = new DatabaseSync(source, { readOnly: true })
if (one(was, "PRAGMA integrity_check") !== "ok") fail(`${source} is not sound`)
const before = { version: Number(one(was, "PRAGMA user_version")), counts: counts(was), translations: translations(was) }

// 2. a copy of it in its new place, and its pages
mkdirSync(to, { recursive: true })
await backup(was, book)
was.close()
execFileSync("cp", ["-c", "-R", join(from, "pages"), join(to, "pages")])
console.log(`copied: ${book} (version ${before.version}), ${readdirSync(join(to, "pages")).length} pages`)

// 3. to this app's version, and to the final edition — each backed up first, put back if in doubt
const resync = (apply: boolean) => execFileSync(process.execPath, [resolve(import.meta.dirname, "resync.ts"), book, resolve(importArg), ...(apply ? ["--apply"] : [])], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] })
console.log(resync(true))

// 4. what must be as it was
const now = new DatabaseSync(book, { readOnly: true })
const after = { version: Number(one(now, "PRAGMA user_version")), counts: counts(now), translations: translations(now), integrity: one(now, "PRAGMA integrity_check"), flagged: Number(one(now, "SELECT count(*) FROM source_before WHERE flagged = 1")) }
now.close()
const problems: string[] = []
if (after.integrity !== "ok") problems.push(`integrity check: ${after.integrity}`)
// the tables the move to the final edition may change (server/resync/apply.ts), and those this app's versions add
const changing = new Set(["chapter", "segment", "segment_box", "note", "page", "source_before", "draft", "meta"])
for (const [table, n] of Object.entries(before.counts)) if (!changing.has(table) && after.counts[table] !== n) problems.push(`${table}: ${n} rows before, ${after.counts[table] ?? "none"} after`)
// notes: the author's may grow with the final edition's; none of the translator's may be lost
const notes = (path: string, kind: string) => {
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    return Number(one(db, "SELECT count(*) FROM note WHERE kind = ?", kind))
  } finally {
    db.close()
  }
}
if (notes(book, "translator") !== notes(source, "translator")) problems.push("translator's notes: not as many as before")
if (notes(book, "author") < notes(source, "author")) problems.push("author's notes: fewer than before")
for (const [id, doc] of before.translations) if (after.translations.get(id) !== doc) problems.push(`¶${id}: its translation is not as it was`)
if (after.translations.size !== before.translations.size) problems.push(`translations: ${before.translations.size} before, ${after.translations.size} after`)
if (sha(source) !== sourceSha || statSync(source).mtimeMs !== sourceMtime) problems.push(`${source} changed: it was to be read only`)

console.log(JSON.stringify({
  version: `${before.version} → ${after.version}`,
  paragraphs: `${before.counts.segment} → ${after.counts.segment}`,
  chapters: `${before.counts.chapter} → ${after.counts.chapter}`,
  translations: `${before.translations.size}, letter for letter`,
  flagged: after.flagged,
  unchanged: Object.keys(before.counts).filter((t) => !changing.has(t)).map((t) => `${t} ${before.counts[t]}`).join(", "),
  prototype: sha(source) === sourceSha ? "untouched, byte for byte" : "CHANGED",
}, null, 2))
if (problems.length) fail(`the moved book is in doubt:\n- ${problems.join("\n- ")}\nThe prototype's book is as it was; ${to} may be removed.`)
console.log(`moved: ${book}`)
