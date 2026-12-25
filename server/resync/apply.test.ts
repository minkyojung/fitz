// Carrying out a plan: the book takes the new edition's source and keeps everything else — above all its
// translations. Invented books first; the last test moves a copy of the real one, when its new import is at hand.
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { openBook } from "../book.ts"
import { openWriter } from "../commands.ts"
import { bookCopy, newBook } from "../testing.ts"
import { applyResync } from "./apply.ts"
import { planResync } from "./plan.ts"

const doc = (text: string) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })

const A = "The harbour was quiet when the first boat came in from the south with its load of green fruit."
const B = "Nobody on the dock had seen a cargo like it, and the foreman sent a boy running for the owner."
const C = "By noon the price had been agreed and the crates were stacked along the wall of the old customs shed."
const D = "He wrote the figure in his ledger twice, once in ink and once in pencil, as his father had taught him."
const E = "That evening the rain began, and it did not stop until the river had taken the lower road and the bridge."
const F = "In the morning the owner walked the length of the dock and counted what the water had left him."

type Paragraph = string | { text: string; target?: string; kind?: string; page?: number }
type Fill = (db: DatabaseSync) => void

describe("moving a book to another edition", () => {
  let dir: string
  let n = 0
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-resync-apply-")) })
  after(() => rmSync(dir, { recursive: true, force: true }))

  /** A book of titled chapters; paragraph ids run from 1 in the order given. Each paragraph has a box on its page, and
   *  the pages are `pages` in number, their pictures named for the edition. */
  async function book(chapters: [string, Paragraph[]][], { pages = 3, edition = "old", fill }: { pages?: number; edition?: string; fill?: Fill } = {}): Promise<string> {
    return newBook(join(dir, `book-${n++}.db`), (db) => {
      db.prepare("UPDATE book SET source_pdf = ?").run(`/${edition}.pdf`)
      for (let p = 1; p <= pages; p++) db.prepare("INSERT INTO page(book_id, page_no, pdf_index, image_path) VALUES (1, ?, ?, ?)").run(p, p, `out/pages/${edition}-${p}.png`)
      let id = 1
      chapters.forEach(([title, paragraphs], c) => {
        db.prepare("INSERT INTO chapter(id, book_id, idx, title, start_page) VALUES (?, 1, ?, ?, 1)").run(c + 1, c, title)
        paragraphs.forEach((p, i) => {
          const { text, target, kind = "paragraph", page = 1 } = typeof p === "string" ? { text: p } : p
          db.prepare("INSERT INTO segment(id, chapter_id, idx, kind, page_start, page_end, ocr_text, source_doc, source_text, target_doc, target_text, status, verified) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)")
            .run(id, c + 1, i, kind, page, page, text, doc(text), text, target ? doc(target) : null, target ?? null, target ? "reviewed" : "untranslated")
          db.prepare("INSERT INTO segment_box(segment_id, page_no, x0, y0, x1, y1) VALUES (?, ?, 0.1, ?, 0.9, ?)").run(id, page, edition === "old" ? 0.1 : 0.5, edition === "old" ? 0.2 : 0.6)
          id++
        })
      })
      fill?.(db)
    })
  }
  const rows = (path: string, sql: string) => {
    const db = new DatabaseSync(path, { readOnly: true })
    try {
      return db.prepare(sql).all().map((r) => ({ ...r }))
    } finally {
      db.close()
    }
  }
  /** Everything in a book, to see that nothing moved. */
  const dump = (path: string) => JSON.stringify(rows(path, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name").map(({ name }) => [name, rows(path, `SELECT * FROM "${String(name)}"`)]))
  async function move(oldPath: string, newPath: string, options: { beforeCheck?: (db: DatabaseSync) => void } = {}) {
    const [old, next] = [new DatabaseSync(oldPath, { readOnly: true }), new DatabaseSync(newPath, { readOnly: true })]
    const plan = planResync(old, next)
    old.close()
    next.close()
    return applyResync(oldPath, newPath, plan, { backupDir: `${oldPath}.backups`, ...options })
  }

  test("each paragraph keeps its id and its translation and takes the new source; what only one edition has is put in or taken out", async () => {
    const old = await book([["Prologue", [{ text: A, target: "항구는 조용했다." }, B, { text: `${C} ${D}`, target: "정오에 값이 정해졌다. 그는 장부에 두 번 적었다." }, E]]])
    const next = await book(
      [["Preface", [F]], ["Prologue", [A.replace("green fruit", "yellow fruit"), { text: B, kind: "blockquote", page: 2 }, C, D, F]]],
      { edition: "new", pages: 4 },
    )
    // a change made before the move, which ⌘Z must not bring back afterwards
    const writer = openWriter(old)
    writer.execute("updateSegment", { id: 2, verified: false })
    writer.close()

    const done = await move(old, next)
    assert.ok(existsSync(done.backup))
    assert.deepEqual({ replaced: done.replaced, inserted: done.inserted, removed: done.removed, regrouped: done.regrouped, flagged: done.flagged }, { replaced: 2, inserted: 3, removed: 1, regrouped: 1, flagged: 2 })

    assert.deepEqual(rows(old, "SELECT idx, title FROM chapter ORDER BY idx"), [{ idx: 0, title: "Preface" }, { idx: 1, title: "Prologue" }])
    assert.deepEqual(
      rows(old, "SELECT s.id, c.title, s.idx, s.kind, s.page_start, s.source_text, s.target_text, s.status, s.verified FROM segment s JOIN chapter c ON c.id = s.chapter_id ORDER BY c.idx, s.idx").map((r) => Object.values(r)),
      [
        [5, "Preface", 0, "paragraph", 1, F, null, "untranslated", 0],
        [1, "Prologue", 0, "paragraph", 1, A.replace("green fruit", "yellow fruit"), "항구는 조용했다.", "reviewed", 0],
        [2, "Prologue", 1, "blockquote", 2, B, null, "untranslated", 0],
        // the paragraph the new edition cuts in two keeps its whole translation on the first half
        [3, "Prologue", 2, "paragraph", 1, C, "정오에 값이 정해졌다. 그는 장부에 두 번 적었다.", "reviewed", 0],
        [6, "Prologue", 3, "paragraph", 1, D, null, "untranslated", 0],
        [7, "Prologue", 4, "paragraph", 1, F, null, "untranslated", 0],
      ],
    )
    // the source as it was is kept; flagged where the words changed under a translation, or its paragraph was cut
    assert.deepEqual(rows(old, "SELECT segment_id, source_text, flagged, seen_at FROM source_before ORDER BY segment_id").map((r) => Object.values(r)), [
      [1, A, 1, null],
      [2, B, 0, null],
      [3, `${C} ${D}`, 1, null],
    ])
    // the document and the text extracted are the new edition's, as one
    for (const r of rows(old, "SELECT source_doc, source_text, ocr_text FROM segment")) {
      assert.equal(r.source_doc, doc(String(r.source_text)))
      assert.equal(r.ocr_text, r.source_text)
    }
    // the boxes and the pages are the new edition's
    assert.deepEqual(rows(old, "SELECT DISTINCT y0 FROM segment_box"), [{ y0: 0.5 }])
    assert.equal(rows(old, "SELECT 1 FROM segment_box").length, 6)
    assert.deepEqual(rows(old, "SELECT page_no, image_path FROM page ORDER BY page_no").map((r) => r.image_path), ["out/pages/new-1.png", "out/pages/new-2.png", "out/pages/new-3.png", "out/pages/new-4.png"])
    assert.equal(rows(old, "SELECT source_pdf FROM book")[0]!.source_pdf, "/new.pdf")

    // the book opens as any book, and nothing from before the move can be taken back
    const reader = openBook(old)
    assert.equal(reader.listChapters().length, 2)
    assert.equal(reader.listSegments(1).length, 5)
    reader.close()
    const again = openWriter(old)
    assert.equal(again.undo(), null)
    again.close()
  })

  test("two paragraphs the new edition joins become the first; what belonged to the second goes with it", async () => {
    const old = await book([["Prologue", [A, B, C, D]]], { fill: (db) => db.prepare("INSERT INTO comment(id, segment_id, side, body) VALUES (1, 3, 'source', 'why here?')").run() })
    const done = await move(old, await book([["Prologue", [A, `${B} ${C}`, D]]], { edition: "new" }))
    assert.equal(done.regrouped, 1)
    assert.deepEqual(rows(old, "SELECT id, idx, source_text FROM segment ORDER BY idx").map((r) => Object.values(r)), [[1, 0, A], [2, 1, `${B} ${C}`], [4, 2, D]])
    assert.deepEqual(rows(old, "SELECT id, segment_id FROM comment"), [{ id: 1, segment_id: 2 }])
    assert.equal(rows(old, "SELECT source_text FROM source_before WHERE segment_id = 2")[0]!.source_text, `${B} ${C}`)
  })

  test("a move that would lose a translation is not made: the book is left as it was", async () => {
    // the second of two paragraphs the new edition joins is translated
    const old = await book([["Prologue", [A, B, { text: C, target: "정오에 값이 정해졌다." }, D]]])
    const was = dump(old)
    await assert.rejects(move(old, await book([["Prologue", [A, `${B} ${C}`, D]]], { edition: "new" })), /¶3.*translat/)
    assert.equal(dump(old), was)
  })

  test("the author's notes take the new edition's place and words; what the translator did with a note stays", async () => {
    const note = (db: DatabaseSync, id: number, segment: number, quote: string, body: string, kept: { bodyTarget?: string; tgt?: string; kind?: string } = {}) =>
      db.prepare("INSERT INTO note(id, segment_id, kind, src_exact, src_start, src_end, orig_page, orig_quote, body_source, body_target, tgt_exact, anchored) VALUES (?, ?, ?, ?, 0, 1, 1, ?, ?, ?, ?, 1)")
        .run(id, segment, kept.kind ?? "author", quote, quote, body, kept.bodyTarget ?? null, kept.tgt ?? null)
    const old = await book([["Prologue", [{ text: A, target: "항구는 조용했다." }, B, C, E]]], {
      fill(db) {
        note(db, 1, 1, "first boat", "See the harbour master's log for that week.", { bodyTarget: "항만장의 그 주 일지를 보라.", tgt: "조용했다" })
        note(db, 2, 2, "a cargo like it", "The manifest is lost.")
        note(db, 3, 3, "customs shed", "Torn down in the flood.")
        note(db, 4, 1, "", "", { kind: "translator", bodyTarget: "역주", tgt: "항구" })
        // the only thing that belongs to a paragraph the new edition does not have
        note(db, 5, 4, "the lower road", "Rebuilt in 1911.")
      },
    })
    const next = await book([["Prologue", [A, B, C]]], {
      edition: "new",
      fill(db) {
        // the new edition hangs the first note on the second paragraph
        note(db, 1, 2, "first boat", "See the harbour master’s log for that week.")
        note(db, 2, 3, "the price had been agreed", "At nine cents a bunch.")
      },
    })
    const done = await move(old, next)
    const notes = rows(old, "SELECT n.id, n.kind, s.source_text, n.orig_quote, n.body_source, n.body_target, n.tgt_exact FROM note n JOIN segment s ON s.id = n.segment_id ORDER BY n.id").map((r) => Object.values(r))
    assert.deepEqual(notes.slice(0, 2), [
      [1, "author", B, "first boat", "See the harbour master’s log for that week.", "항만장의 그 주 일지를 보라.", "조용했다"],
      [4, "translator", A, "", "", "역주", "항구"],
    ])
    assert.deepEqual(notes.slice(2).map((r) => r.slice(1)), [["author", C, "the price had been agreed", "At nine cents a bunch.", null, null]])
    // a paragraph kept only for a note that then went is taken out with it
    assert.deepEqual(rows(old, "SELECT id FROM segment ORDER BY idx"), [{ id: 1 }, { id: 2 }, { id: 3 }])
    assert.deepEqual({ kept: done.kept, removed: done.removed }, { kept: 0, removed: 1 })
  })

  test("words quoted from the source that the new edition writes with other marks are quoted as it writes them", async () => {
    const old = await book([["Prologue", [{ text: "He said \"twenty-five men\" and no more.", target: "그는 스물다섯 명이라고만 했다." }, B]]], {
      fill(db) {
        db.prepare("INSERT INTO glossary(book_id, term, translation) VALUES (1, 'dock', ''), (1, 'owner', '')").run()
        db.prepare("INSERT INTO relation(id, book_id, from_term, to_term, label, segment_id, quote) VALUES (1, 1, 'dock', 'owner', 'belongs to', 1, '\"twenty-five men\"')").run()
        db.prepare("INSERT INTO comment(id, segment_id, side, src_exact, src_prefix, src_suffix, src_start, src_end, body) VALUES (1, 1, 'source', 'twenty-five', 'He said \"', ' men\" and no more.', 9, 20, 'sure?')").run()
      },
    })
    // words chosen for the wiki's inbox, anchored as the comment's are (a table of a later version than the prototype's)
    const kept = new DatabaseSync(old)
    kept.prepare("INSERT INTO wiki_inbox(id, kind, segment_id, src_exact, src_prefix, src_suffix, src_start, src_end) VALUES (1, 'note', 1, 'twenty-five', 'He said \"', ' men\" and no more.', 9, 20)").run()
    kept.close()
    const done = await move(old, await book([["Prologue", ["He said “twenty- five men” and no more.", B]]], { edition: "new" }))
    assert.equal(done.requoted, 3)
    assert.equal(rows(old, "SELECT quote FROM relation")[0]!.quote, "twenty- five men")
    assert.deepEqual(rows(old, "SELECT src_exact, src_prefix, src_suffix, src_start, src_end FROM comment")[0], { src_exact: "twenty- five", src_prefix: "He said “", src_suffix: " men” and no more.", src_start: 9, src_end: 21 })
    assert.deepEqual(rows(old, "SELECT src_exact, src_prefix, src_suffix, src_start, src_end FROM wiki_inbox")[0], rows(old, "SELECT src_exact, src_prefix, src_suffix, src_start, src_end FROM comment")[0])
  })

  test("a plan made from other books is refused, and one for a book already moved", async () => {
    const [old, other, next] = [await book([["Prologue", [A, B]]]), await book([["Prologue", [A, C]]]), await book([["Prologue", [A, D]]], { edition: "new" })]
    const [o, x] = [new DatabaseSync(other, { readOnly: true }), new DatabaseSync(next, { readOnly: true })]
    const plan = planResync(o, x)
    o.close()
    x.close()
    const was = dump(old)
    await assert.rejects(applyResync(old, next, plan, { backupDir: `${old}.backups` }), /plan was made from another book/)
    assert.equal(dump(old), was)
    assert.deepEqual(readdirSync(`${old}.backups`).filter((name) => name.includes("before-resync")), [], "nothing was backed up: nothing was begun")
    // moved once, a book holds the source it had before: a second move would write over it
    await move(other, next)
    await assert.rejects(move(other, next), /already moved/)
  })

  test("a move that leaves the book unsound is undone: the book is put back from the backup, exactly as it was", async () => {
    const old = await book([["Prologue", [{ text: A, target: "항구는 조용했다." }, B]]])
    const was = dump(old)
    const next = await book([["Prologue", [A.replace("quiet", "still"), B]]], { edition: "new" })
    await assert.rejects(move(old, next, { beforeCheck: (db) => db.exec("UPDATE segment SET target_text = 'something else' WHERE id = 1") }), /translation of ¶1.*put back/)
    assert.equal(dump(old), was)
    await assert.rejects(move(old, next, { beforeCheck: (db) => db.exec("INSERT INTO meta(key, value) VALUES ('stray', 'row')") }), /table meta.*put back/)
    assert.equal(dump(old), was)
    assert.equal(readdirSync(`${old}.backups`).filter((name) => name.includes("before-resync")).length, 2)
    // put back, it is the book it was: it opens for writing, and can be moved
    openWriter(old).close()
    await move(old, next)
  })

  // The real book and its new import (dev-data/reimport, made by hand from the publisher's PDF: not in every checkout).
  const IMPORT = process.env.FITZ_REIMPORT ?? resolve(import.meta.dirname, "../../dev-data/reimport/out/book.db")
  test("the real book: every translation is as it was, nothing that belongs to a paragraph is lost, and the book opens", { skip: !existsSync(IMPORT) && `no new import at ${IMPORT}` }, async () => {
    const { path } = await bookCopy(join(dir, "real"), "migrated")
    const translations = "SELECT id, target_doc, target_text, status FROM segment WHERE target_doc IS NOT NULL ORDER BY id"
    const kept = ["segment_version", "comment", "relation", "drill_card", "drill_pick", "drill_review", "drill_run", "agent_conversation", "agent_turn", "agent_suggestion", "ops", "glossary"]
    const counts = () => kept.map((t) => [t, rows(path, `SELECT count(*) AS n FROM ${t}`)[0]!.n])
    const translatorNotes = "SELECT * FROM note WHERE kind = 'translator' OR coalesce(body_target, '') <> '' OR tgt_exact IS NOT NULL ORDER BY id"
    const worked = (p: string) => rows(p, translatorNotes).map(({ id, kind, body_target, tgt_exact, tgt_start, tgt_end }) => ({ id, kind, body_target, tgt_exact, tgt_start, tgt_end }))
    const [before, countsBefore, notesBefore] = [rows(path, translations), counts(), worked(path)]
    assert.ok(before.length > 100)

    const done = await move(path, IMPORT)
    assert.deepEqual(rows(path, translations), before)
    assert.deepEqual(counts(), countsBefore)
    // the translator's own notes, and what they did with the author's, are all there
    assert.ok(notesBefore.length >= 25)
    assert.deepEqual(worked(path), notesBefore)
    // the book is the new edition's: its chapters, its paragraphs but for those the book alone keeps, its pages
    assert.deepEqual(rows(path, "SELECT title FROM chapter ORDER BY idx"), rows(IMPORT, "SELECT title FROM chapter ORDER BY idx"))
    assert.deepEqual(rows(path, "SELECT page_no, pdf_index FROM page ORDER BY pdf_index"), rows(IMPORT, "SELECT page_no, pdf_index FROM page ORDER BY pdf_index"))
    const texts = (p: string) => rows(p, "SELECT c.idx AS chapter, s.source_text FROM segment s JOIN chapter c ON c.id = s.chapter_id ORDER BY c.idx, s.idx").map((r) => `${r.chapter} ${r.source_text}`)
    const [mine, theirs] = [texts(path), texts(IMPORT)]
    assert.equal(mine.length, theirs.length + done.kept)
    assert.equal(mine.filter((t) => !theirs.includes(t)).length, done.kept)
    if (done.kept === 0) assert.deepEqual(mine, theirs)
    // every flag is on a translated paragraph
    assert.equal(rows(path, "SELECT 1 FROM source_before b JOIN segment s ON s.id = b.segment_id WHERE b.flagged = 1 AND s.target_doc IS NULL").length, 0)
    assert.equal(rows(path, "SELECT 1 FROM source_before WHERE flagged = 1").length, done.flagged)
    const reader = openBook(path)
    assert.equal(reader.listChapters().length, 30)
    for (const chapter of reader.listChapters()) assert.equal(reader.listSegments(chapter.id).length, chapter.segmentCount)
    reader.close()
  })
})
