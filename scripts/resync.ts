// Move a book to another edition of its source: plan, show the plan, and — with --apply — carry it out.
//
//   node scripts/resync.ts <book.db> <import folder>            what would be done; nothing is written
//   node scripts/resync.ts <book.db> <import folder> --apply    do it
//
// <import folder> holds the new import: book.db and pages/ (as scripts/dev-data.sh lays a book out). The book's page
// pictures stand beside it in pages/; the ones it had are kept as pages.before-resync/. Run with the app closed: the
// book has one writer. The book's database is backed up first and put back if anything is in doubt (server/resync).
import { cpSync, existsSync, renameSync } from "node:fs"
import { basename, dirname, join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"

import { migrate } from "../server/migrate.ts"
import { applyResync } from "../server/resync/apply.ts"
import { planResync } from "../server/resync/plan.ts"

const [bookArg, importArg, flag] = process.argv.slice(2)
if (!bookArg || !importArg || (flag !== undefined && flag !== "--apply")) {
  console.error("usage: node scripts/resync.ts <book.db> <import folder> [--apply]")
  process.exit(2)
}
const book = resolve(bookArg)
const imported = join(resolve(importArg), "book.db")
const [pages, newPages] = [join(dirname(book), "pages"), join(resolve(importArg), "pages")]
const backupDir = join(dirname(book), "backups")
for (const needed of [book, imported, newPages]) if (!existsSync(needed)) throw new Error(`nothing at ${needed}`)

// a book is moved at the version this app writes, as the app would bring it there on opening it
await migrate(book, { backupDir })
const [old, next] = [new DatabaseSync(book, { readOnly: true }), new DatabaseSync(imported, { readOnly: true })]
const plan = planResync(old, next)
const missing = next.prepare("SELECT image_path FROM page").all().map((p) => basename(String(p.image_path))).filter((name) => !existsSync(join(newPages, name)))
old.close()
next.close()
if (missing.length) throw new Error(`${missing.length} page picture(s) of the new import are not in ${newPages} (first: ${missing[0]})`)

const steps = plan.chapters.flatMap((c) => c.steps)
const count = <T extends { do: string }>(list: T[]) => Object.fromEntries([...new Set(list.map((s) => s.do))].sort().map((what) => [what, list.filter((s) => s.do === what).length]))
console.log(JSON.stringify({
  chapters: { planned: plan.chapters.length, new: plan.chapters.filter((c) => c.oldId === null).length },
  paragraphs: count(steps),
  flagged: steps.filter((s) => "flag" in s && s.flag).length,
  notes: count(plan.notes),
  quotes: Object.fromEntries(["yes", "marks", "no"].map((found) => [found, plan.quotes.filter((q) => q.found === found).length])),
}, null, 2))

if (flag !== "--apply") console.log("nothing was written (--apply carries it out)")
else {
  const done = await applyResync(book, imported, plan, { backupDir })
  // the pictures after the database: were this cut short, the book still opens, with the old pictures under new numbers
  if (existsSync(pages)) renameSync(pages, `${pages}.before-resync`)
  cpSync(newPages, pages, { recursive: true })
  console.log(JSON.stringify(done, null, 2))
}
