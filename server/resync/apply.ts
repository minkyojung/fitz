// Carrying out a plan (plan.ts): the book takes the new edition's source, paragraph by paragraph, and keeps its
// paragraphs' ids — and so their translations and all that belongs to them.
//
// As a migration is done (migrate.ts): back up → change, in one transaction → check → on any doubt, put the backup back.
// It is not one of the book's changes: nothing is logged in `ops`, and nothing made before it can be taken back after
// it (the log holds the old source). It is run with the book closed, by hand (scripts/resync.ts).
import { copyFileSync, existsSync, mkdirSync, rmSync } from "node:fs"
import { basename, join } from "node:path"
import { DatabaseSync, backup, type SQLInputValue, type SQLOutputValue } from "node:sqlite"

import { LATEST, one, stamp, tableCounts, unsound } from "../migrate.ts"
import { HOLDING, fingerprint, letters, type Plan } from "./plan.ts"

export interface Applied {
  /** The book as it was. */
  backup: string
  replaced: number
  inserted: number
  removed: number
  /** Paragraphs only the book has, left in it because something belongs to them. */
  kept: number
  /** Places where the two editions cut the text into paragraphs differently. */
  regrouped: number
  /** Translated paragraphs whose source changed in its words, or was cut differently: for the translator to look at. */
  flagged: number
  /** Quotations of the source rewritten as the new edition writes them. */
  requoted: number
}

type Row = Record<string, SQLOutputValue>
/** A row's columns by name, each known to be there (a column misnamed here is an error, not a NULL written). */
const columns = (row: Row, ...names: string[]): SQLInputValue[] =>
  names.map((name) => {
    const value = row[name]
    if (value === undefined) throw new Error(`no column ${name}`)
    return value
  })

/** Tables this may add rows to or take rows from. Every other table must hold as many rows after as before. */
const CHANGING = ["chapter", "segment", "segment_box", "note", "page", "source_before", "draft"]

/** Where `quote` stands in `text`, going by letters and digits alone — the two may differ in their marks. Only when it
 *  stands there once. */
function requote(text: string, quote: string): { start: number; end: number } | null {
  const at: number[] = []
  let flat = ""
  for (let i = 0; i < text.length; i++) {
    for (const _ of letters(text[i]!)) at.push(i)
    flat += letters(text[i]!)
  }
  const wanted = letters(quote)
  const found = wanted ? flat.indexOf(wanted) : -1
  if (found === -1 || flat.indexOf(wanted, found + 1) !== -1) return null
  return { start: at[found]!, end: at[found + wanted.length - 1]! + 1 }
}

export async function applyResync(
  path: string,
  importPath: string,
  plan: Plan,
  { backupDir, now = new Date(), beforeCheck }: {
    backupDir: string
    now?: Date
    /** For tests: runs after the move and before it is checked, to see a move gone wrong put back. */
    beforeCheck?: (db: DatabaseSync) => void
  },
): Promise<Applied> {
  if (!existsSync(path)) throw new Error(`no book database at ${path}`)
  const next = new DatabaseSync(importPath, { readOnly: true })
  let db = new DatabaseSync(path)
  try {
    db.exec("PRAGMA foreign_keys = ON")
    const version = Number(one(db, "PRAGMA user_version"))
    if (version !== LATEST) throw new Error(`${path} is at book version ${version}; a book is moved at version ${LATEST} (open it with the app once)`)
    if (Number(one(db, "SELECT count(*) FROM source_before")) > 0) throw new Error(`${path} was already moved to another edition: it holds the source it had before`)
    if (fingerprint(db) !== plan.from.old || fingerprint(next) !== plan.from.new) throw new Error("the plan was made from another book or another import than these: plan again")

    // 1. the backup, checked before anything is changed (as migrate.ts does)
    mkdirSync(backupDir, { recursive: true })
    let kept = join(backupDir, `${basename(path, ".db")}.before-resync.${stamp(now)}.db`)
    for (let i = 2; existsSync(kept); i++) kept = join(backupDir, `${basename(path, ".db")}.before-resync.${stamp(now)}-${i}.db`)
    await backup(db, kept)
    const whole = new DatabaseSync(kept)
    try {
      const mode = one(whole, "PRAGMA journal_mode = DELETE")
      if (mode !== "delete") throw new Error(`the backup at ${kept} could not be made one file (journal mode ${mode}); the book was not touched`)
    } finally {
      whole.close()
    }
    const before = tableCounts(db)
    const copy = new DatabaseSync(kept, { readOnly: true })
    try {
      const why = unsound(copy, before)
      if (why) throw new Error(`the backup at ${kept} is not sound (${why}); the book was not touched`)
    } finally {
      copy.close()
    }
    const translations = () => db.prepare("SELECT id, target_doc, target_text, status FROM segment WHERE target_doc IS NOT NULL ORDER BY id").all().map((r) => ({ ...r }))
    const translated = translations()

    // 2. the move, in one transaction
    const done: Applied = { backup: kept, replaced: 0, inserted: 0, removed: 0, kept: 0, regrouped: 0, flagged: 0, requoted: 0 }
    db.exec("BEGIN IMMEDIATE")
    try {
      const bookId = Number(one(db, "SELECT id FROM book ORDER BY id LIMIT 1"))
      const newSegment = next.prepare("SELECT * FROM segment WHERE id = ?")
      const newBoxes = next.prepare("SELECT page_no, x0, y0, x1, y1 FROM segment_box WHERE segment_id = ?")
      const oldSegment = db.prepare("SELECT * FROM segment WHERE id = ?")
      const isTranslated = (id: number) => oldSegment.get(id)?.target_doc != null
      const insertBox = db.prepare("INSERT INTO segment_box(segment_id, page_no, x0, y0, x1, y1) VALUES (?, ?, ?, ?, ?, ?)")
      const setBoxes = (id: number, newId: number | null) => {
        db.prepare("DELETE FROM segment_box WHERE segment_id = ?").run(id)
        if (newId !== null) for (const b of newBoxes.all(newId)) insertBox.run(id, ...columns(b, "page_no", "x0", "y0", "x1", "y1"))
      }
      /** The new edition's paragraph each of its ids became in the book. */
      const became = new Map<number, number>()

      // every place is cleared first: (chapter, idx) and (book, idx) are unique
      db.exec("UPDATE chapter SET idx = -idx - 1; UPDATE segment SET idx = -idx - 1")
      const keeps: number[] = []
      for (const [k, chapter] of plan.chapters.entries()) {
        const head = next.prepare("SELECT title, start_page FROM chapter WHERE id = ?").get(chapter.newId)!
        const chapterId = chapter.oldId ?? Number(db.prepare("INSERT INTO chapter(book_id, idx, title, start_page) VALUES (?, ?, ?, ?)").run(bookId, k, ...columns(head, "title", "start_page")).lastInsertRowid)
        if (chapter.oldId !== null) db.prepare("UPDATE chapter SET idx = ?, title = ?, start_page = ? WHERE id = ?").run(k, ...columns(head, "title", "start_page"), chapter.oldId)

        let idx = 0
        let page = Number(head.start_page)
        /** The book's paragraph `id` takes the new paragraph's source and place; what it was is kept. */
        const put = (id: number, newId: number, was: string, flag: boolean) => {
          const n = newSegment.get(newId)!
          db.prepare("INSERT INTO source_before(segment_id, source_text, flagged) VALUES (?, ?, ?)").run(id, was, flag ? 1 : 0)
          // one UPDATE: the trigger gives the paragraph its new version (data contract §3)
          db.prepare("UPDATE segment SET chapter_id = ?, idx = ?, kind = ?, page_start = ?, page_end = ?, ocr_text = ?, source_doc = ?, source_text = ?, verified = 0, updated_at = datetime('now') WHERE id = ?")
            .run(chapterId, idx++, ...columns(n, "kind", "page_start", "page_end", "source_text", "source_doc", "source_text"), id)
          setBoxes(id, newId)
          became.set(newId, id)
          page = Number(n.page_end)
          if (flag) done.flagged++
        }
        const insert = (newId: number) => {
          const n = newSegment.get(newId)!
          const id = Number(db.prepare("INSERT INTO segment(chapter_id, idx, kind, page_start, page_end, ocr_text, source_doc, source_text) VALUES (?, ?, ?, ?, ?, ?, ?, ?)")
            .run(chapterId, idx++, ...columns(n, "kind", "page_start", "page_end", "source_text", "source_doc", "source_text")).lastInsertRowid)
          setBoxes(id, newId)
          became.set(newId, id)
          page = Number(n.page_end)
          done.inserted++
        }
        for (const step of chapter.steps) {
          if (step.do === "replace") {
            put(step.oldId, step.newId, String(oldSegment.get(step.oldId)!.source_text), step.flag)
            done.replaced++
          } else if (step.do === "insert") insert(step.newId)
          else if (step.do === "remove") {
            db.prepare("DELETE FROM segment WHERE id = ?").run(step.oldId)
            done.removed++
          } else if (step.do === "keep") {
            // it stays where it stood, on the page of what stands before it now; where it was on the old scan is gone
            db.prepare("UPDATE segment SET idx = ?, page_start = ?, page_end = ?, verified = 0 WHERE id = ?").run(idx++, page, page, step.oldId)
            setBoxes(step.oldId, null)
            keeps.push(step.oldId)
          } else {
            const [first, ...rest] = step.oldIds as [number, ...number[]]
            const [head1, ...tail] = step.newIds as [number, ...number[]]
            if (rest.length && tail.length) throw new Error(`¶${step.oldIds.join(", ¶")} and ${step.newIds.length} paragraphs of the new edition are the same text cut differently on both sides: this needs a person's decision`)
            const was = step.oldIds.map((id) => String(oldSegment.get(id)!.source_text)).join(" ")
            // Cut in two by the new edition: the first half keeps the whole translation, for the translator to cut.
            // Joined: the first takes the joined text, and what belonged to the others.
            for (const id of rest) {
              if (isTranslated(id)) throw new Error(`¶${id} is translated, and the new edition joins it to ¶${first}: its translation would be lost. This needs a person's decision`)
              for (const table of HOLDING) db.prepare(`UPDATE ${table} SET segment_id = ? WHERE segment_id = ?`).run(first, id)
              db.prepare("DELETE FROM segment WHERE id = ?").run(id)
            }
            put(first, head1, was, step.flag || (tail.length > 0 && isTranslated(first)))
            for (const newId of tail) insert(newId)
            done.regrouped++
          }
        }
      }

      // the author's notes: the new edition's place and words; the translator's work on a note stays on it
      const newNote = next.prepare("SELECT * FROM note WHERE id = ?")
      for (const step of plan.notes) {
        if (step.do === "remove") db.prepare("DELETE FROM note WHERE id = ?").run(step.oldId)
        if (step.do !== "replace" && step.do !== "insert") continue
        const n = newNote.get(step.newId)!
        const segment = became.get(Number(n.segment_id))
        if (segment === undefined) throw new Error(`the new edition's note ${step.newId} is on a paragraph that did not come into the book`)
        const source = [segment, ...columns(n, "src_exact", "src_prefix", "src_suffix", "src_start", "src_end", "orig_page", "orig_quote", "body_source", "anchored")]
        if (step.do === "replace") db.prepare("UPDATE note SET segment_id = ?, src_exact = ?, src_prefix = ?, src_suffix = ?, src_start = ?, src_end = ?, orig_page = ?, orig_quote = ?, body_source = ?, anchored = ? WHERE id = ?").run(...source, step.oldId)
        else db.prepare("INSERT INTO note(segment_id, src_exact, src_prefix, src_suffix, src_start, src_end, orig_page, orig_quote, body_source, anchored, kind) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'author')").run(...source)
      }

      // a paragraph kept for what belonged to it goes after all, if that was a note that went
      for (const id of keeps) {
        const row = oldSegment.get(id)!
        const holds = row.target_doc !== null || HOLDING.some((table) => db.prepare(`SELECT 1 FROM ${table} WHERE segment_id = ? LIMIT 1`).get(id))
        if (holds) {
          db.prepare("INSERT INTO source_before(segment_id, source_text, flagged) VALUES (?, ?, ?)").run(id, String(row.source_text), row.target_doc !== null ? 1 : 0)
          done.kept++
          if (row.target_doc !== null) done.flagged++
        } else {
          db.prepare("DELETE FROM segment WHERE id = ?").run(id)
          done.removed++
        }
      }
      // and the places are closed up
      for (const chapterId of db.prepare("SELECT id FROM chapter").all().map((r) => Number(r.id))) {
        const ids = db.prepare("SELECT id FROM segment WHERE chapter_id = ? ORDER BY idx").all(chapterId).map((r) => Number(r.id))
        db.prepare("UPDATE segment SET idx = -idx - 1 WHERE chapter_id = ?").run(chapterId)
        ids.forEach((id, i) => db.prepare("UPDATE segment SET idx = ? WHERE id = ?").run(i, id))
      }

      // words quoted from the source that the new edition writes with other marks
      const text = (id: unknown) => String(oldSegment.get(Number(id))?.source_text ?? "")
      for (const q of plan.quotes) {
        if (q.found !== "marks") continue
        const row: Row = db.prepare(q.table === "comment" ? "SELECT segment_id, src_exact AS quote FROM comment WHERE id = ?" : `SELECT segment_id, quote FROM ${q.table} WHERE id = ?`).get(q.id)!
        const source = text(row.segment_id)
        const at = requote(source, String(row.quote))
        if (!at) continue
        const exact = source.slice(at.start, at.end)
        if (q.table === "comment") db.prepare("UPDATE comment SET src_exact = ?, src_prefix = ?, src_suffix = ?, src_start = ?, src_end = ? WHERE id = ?").run(exact, source.slice(Math.max(0, at.start - 32), at.start), source.slice(at.end, at.end + 32), at.start, at.end, q.id)
        else db.prepare(`UPDATE ${q.table} SET quote = ? WHERE id = ?`).run(exact, q.id)
        done.requoted++
      }

      // the pages are the new edition's; the PDF it came from
      db.prepare("DELETE FROM page WHERE book_id = ?").run(bookId)
      for (const p of next.prepare("SELECT page_no, pdf_index, image_path FROM page ORDER BY pdf_index").all()) db.prepare("INSERT INTO page(book_id, page_no, pdf_index, image_path) VALUES (?, ?, ?, ?)").run(bookId, ...columns(p, "page_no", "pdf_index", "image_path"))
      db.prepare("UPDATE book SET source_pdf = ? WHERE id = ?").run(one(next, "SELECT source_pdf FROM book ORDER BY id LIMIT 1") as string, bookId)
      // what was being typed into a source that is no longer there
      db.exec("DELETE FROM draft WHERE side = 'source'")
      // nothing logged before this can be taken back: the log holds the old source (data contract §5)
      db.exec("UPDATE meta SET value = (SELECT CAST(coalesce(max(id), 0) AS TEXT) FROM ops) WHERE key = 'undo_floor'")
      db.exec("COMMIT")
    } catch (e) {
      db.exec("ROLLBACK")
      throw e
    }

    // 3. check; on any doubt the backup goes back, and the book is as it was found
    beforeCheck?.(db)
    const restore = (why: string): never => {
      db.close()
      for (const beside of ["-wal", "-shm", "-journal"]) rmSync(path + beside, { force: true })
      copyFileSync(kept, path)
      db = new DatabaseSync(path)
      db.exec("PRAGMA journal_mode = WAL")
      throw new Error(`moving ${path} to the new edition left it unsound (${why}); it was put back from ${kept}`)
    }
    const expected = new Map(before)
    const counts = tableCounts(db)
    for (const table of CHANGING) expected.set(table, counts.get(table) ?? 0)
    const why = unsound(db, expected)
    if (why) restore(why)
    const after = translations()
    for (const [i, was] of translated.entries()) {
      const is = after[i]
      if (!is || is.id !== was.id || is.target_doc !== was.target_doc || is.target_text !== was.target_text || is.status !== was.status) restore(`the translation of ¶${String(was.id)} is not as it was`)
    }
    if (after.length !== translated.length) restore(`${after.length} paragraphs are translated, and ${translated.length} were`)
    const gap = db.prepare("SELECT s.chapter_id FROM segment s GROUP BY s.chapter_id HAVING min(s.idx) <> 0 OR max(s.idx) <> count(*) - 1").get()
    if (gap) restore(`the paragraphs of chapter ${String(gap.chapter_id)} are not numbered from 0 without a gap`)
    const offPage = db.prepare("SELECT s.id FROM segment s WHERE NOT EXISTS (SELECT 1 FROM page p WHERE p.page_no = s.page_start) OR NOT EXISTS (SELECT 1 FROM page p WHERE p.page_no = s.page_end) LIMIT 1").get()
    if (offPage) restore(`¶${String(offPage.id)} is on a page the book does not have`)
    const wanted = Number(one(next, "SELECT count(*) FROM segment")) + done.kept
    if (Number(one(db, "SELECT count(*) FROM segment")) !== wanted) restore(`the book has ${String(one(db, "SELECT count(*) FROM segment"))} paragraphs, and should have ${wanted}`)
    return done
  } finally {
    db.close()
    next.close()
  }
}
