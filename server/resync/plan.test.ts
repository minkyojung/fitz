// Planning a book's move to another edition of its source: which paragraph of the new import takes the place of
// which paragraph of the book, and what happens to the rest. The books here are invented; the last tests plan the
// real one, when its new import is at hand.
import assert from "node:assert/strict"
import { existsSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { bookCopy, newBook } from "../testing.ts"
import { planResync, type Plan, type Step } from "./plan.ts"

const doc = (text: string) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })

const A = "The harbour was quiet when the first boat came in from the south with its load of green fruit."
const B = "Nobody on the dock had seen a cargo like it, and the foreman sent a boy running for the owner."
const C = "By noon the price had been agreed and the crates were stacked along the wall of the old customs shed."
const D = "He wrote the figure in his ledger twice, once in ink and once in pencil, as his father had taught him."
const E = "That evening the rain began, and it did not stop until the river had taken the lower road and the bridge."

type Paragraph = string | { text: string; target?: string; kind?: string }
interface Extra {
  notes?: { segment: number; kind?: string; quote: string; body: string; bodyTarget?: string; tgt?: string }[]
  fill?: (db: DatabaseSync) => void
  /** Run once the book is at this app's version: for what only a later version has a table for. */
  after?: (db: DatabaseSync) => void
}

describe("planning a move to another edition", () => {
  let dir: string
  let n = 0
  const opened: DatabaseSync[] = []
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-resync-")) })
  after(() => {
    for (const db of opened) db.close()
    rmSync(dir, { recursive: true, force: true })
  })

  /** A book of chapters of paragraphs; ids run from 1 in the order given. */
  async function book(chapters: Paragraph[][], extra: Extra = {}): Promise<DatabaseSync> {
    const path = await newBook(join(dir, `book-${n++}.db`), (db) => {
      let id = 1
      chapters.forEach((paragraphs, c) => {
        db.prepare("INSERT INTO chapter(id, book_id, idx, title, start_page) VALUES (?, 1, ?, ?, ?)").run(c + 1, c, `Chapter ${c + 1}`, c * 10 + 1)
        paragraphs.forEach((p, i) => {
          const { text, target, kind = "paragraph" } = typeof p === "string" ? { text: p } : p
          db.prepare("INSERT INTO segment(id, chapter_id, idx, kind, page_start, page_end, ocr_text, source_doc, source_text, target_doc, target_text, status) VALUES (?, ?, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?)")
            .run(id++, c + 1, i, kind, text, doc(text), text, target ? doc(target) : null, target ?? null, target ? "draft" : "untranslated")
        })
      })
      for (const note of extra.notes ?? [])
        db.prepare("INSERT INTO note(segment_id, kind, orig_quote, body_source, body_target, tgt_exact, anchored) VALUES (?, ?, ?, ?, ?, ?, 1)")
          .run(note.segment, note.kind ?? "author", note.quote, note.body, note.bodyTarget ?? null, note.tgt ?? null)
      extra.fill?.(db)
    })
    if (extra.after) {
      const db = new DatabaseSync(path)
      extra.after(db)
      db.close()
    }
    const db = new DatabaseSync(path, { readOnly: true })
    opened.push(db)
    return db
  }
  const steps = (plan: Plan, chapter = 0): Step[] => plan.chapters[chapter]!.steps

  test("the same paragraphs in the same order are each replaced by their own, and nothing is flagged", async () => {
    const plan = planResync(await book([[A, B, C]]), await book([[A, B, C]]))
    assert.deepEqual(steps(plan), [
      { do: "replace", oldId: 1, newId: 1, change: "none", flag: false },
      { do: "replace", oldId: 2, newId: 2, change: "none", flag: false },
      { do: "replace", oldId: 3, newId: 3, change: "none", flag: false },
    ])
  })

  test("accents, quotation marks, hyphens and spaces are not a change of words; a word is — and it is flagged only where there is a translation", async () => {
    const old = await book([[
      { text: "Davila said \"no\" to the twenty-five men.", target: "다빌라는 스물다섯 명에게 아니라고 했다." },
      { text: "He has a ledger and a pocket full of coins.", target: "그는 장부를 가지고 있다." },
      "He has a ledger and a pocket full of coins, she said.",
    ]])
    const next = await book([[
      "Dávila said “no” to the twenty- five men.",
      "He had a ledger and a pocket full of coins.",
      "He had a ledger and a pocket full of coins, she said.",
    ]])
    assert.deepEqual(steps(planResync(old, next)), [
      { do: "replace", oldId: 1, newId: 1, change: "marks", flag: false },
      { do: "replace", oldId: 2, newId: 2, change: "words", flag: true },
      { do: "replace", oldId: 3, newId: 3, change: "words", flag: false },
    ])
  })

  test("a paragraph only the new edition has is put in where it stands; one only the book has is taken out", async () => {
    const plan = planResync(await book([[A, B, C]]), await book([[A, D, C]]))
    assert.deepEqual(steps(plan), [
      { do: "replace", oldId: 1, newId: 1, change: "none", flag: false },
      { do: "remove", oldId: 2 },
      { do: "insert", newId: 2 },
      { do: "replace", oldId: 3, newId: 3, change: "none", flag: false },
    ])
  })

  test("a paragraph only the book has is kept when something belongs to it: a translation, a note, a comment", async () => {
    const old = await book([[A, { text: B, target: "번역" }, C, D, E]], {
      notes: [{ segment: 3, kind: "translator", quote: "", body: "", bodyTarget: "역주" }],
      fill: (db) => db.prepare("INSERT INTO comment(segment_id, side, body) VALUES (4, 'source', 'why?')").run(),
    })
    const plan = planResync(old, await book([[A, E]]))
    assert.deepEqual(steps(plan), [
      { do: "replace", oldId: 1, newId: 1, change: "none", flag: false },
      { do: "keep", oldId: 2, holds: ["translation"] },
      { do: "keep", oldId: 3, holds: ["note"] },
      { do: "keep", oldId: 4, holds: ["comment"] },
      { do: "replace", oldId: 5, newId: 2, change: "none", flag: false },
    ])
  })

  test("a paragraph the new edition cuts in two, and two it joins, are found as groups, not as a loss and a gain", async () => {
    const split = planResync(await book([[A, `${B} ${C}`, D]]), await book([[A, B, C, D]]))
    assert.deepEqual(steps(split), [
      { do: "replace", oldId: 1, newId: 1, change: "none", flag: false },
      { do: "regroup", oldIds: [2], newIds: [2, 3], change: "none", flag: false },
      { do: "replace", oldId: 3, newId: 4, change: "none", flag: false },
    ])
    const merged = planResync(await book([[A, B, { text: C, target: "번역" }, D]]), await book([[A, `${B} ${C}`, D]]))
    assert.deepEqual(steps(merged), [
      { do: "replace", oldId: 1, newId: 1, change: "none", flag: false },
      { do: "regroup", oldIds: [2, 3], newIds: [2], change: "none", flag: false },
      { do: "replace", oldId: 4, newId: 3, change: "none", flag: false },
    ])
  })

  test("paragraphs are paired within their chapter and in order: one that moved is not followed", async () => {
    const plan = planResync(await book([[A, B], [C, D]]), await book([[B, A], [C, D, A]]))
    // in the first chapter only one of the two can keep its place; the other is taken out and put in
    const first = steps(plan, 0)
    assert.equal(first.filter((s) => s.do === "replace").length, 1)
    assert.equal(first.filter((s) => s.do === "remove").length, 1)
    assert.equal(first.filter((s) => s.do === "insert").length, 1)
    assert.deepEqual(steps(plan, 1), [
      { do: "replace", oldId: 3, newId: 3, change: "none", flag: false },
      { do: "replace", oldId: 4, newId: 4, change: "none", flag: false },
      { do: "insert", newId: 5 },
    ])
  })

  test("a title worded differently is the same chapter; a chapter only the new edition has is put in whole; one only the book has is not planned", async () => {
    const titled = (titles: string[], chapters: Paragraph[][]) => book(chapters, { fill: (db) => titles.forEach((title, c) => db.prepare("UPDATE chapter SET title = ? WHERE idx = ?").run(title, c)) })
    const reworded = planResync(await titled(["14: The Fish That Swallowed the Whale"], [[A]]), await titled(["14: The Fish That Ate the Whale"], [[A]]))
    assert.deepEqual(reworded.chapters.map((c) => [c.idx, c.oldId, c.newId]), [[0, 1, 1]])

    // a preface before the first chapter, a bibliography after the last
    const old = await titled(["Prologue", "1: Selma"], [[A], [B, C]])
    const next = await titled(["Preface", "Prologue", "1: Selma", "Bibliography"], [[D, E], [A], [B, C], [E]])
    const plan = planResync(old, next)
    assert.deepEqual(plan.chapters.map((c) => [c.idx, c.oldId, c.newId]), [[0, null, 1], [1, 1, 2], [2, 2, 3], [3, null, 4]])
    assert.deepEqual(steps(plan, 0), [{ do: "insert", newId: 1 }, { do: "insert", newId: 2 }])
    assert.deepEqual(steps(plan, 1), [{ do: "replace", oldId: 1, newId: 3, change: "none", flag: false }])
    assert.deepEqual(steps(plan, 3), [{ do: "insert", newId: 6 }])

    await assert.rejects(async () => planResync(await titled(["Prologue", "1: Selma"], [[A], [B]]), await titled(["Prologue"], [[A]])), /“1: Selma”.*not among/)
    // nor is a chapter found out of its order
    await assert.rejects(async () => planResync(await titled(["Prologue", "1: Selma"], [[A], [B]]), await titled(["1: Selma", "Prologue"], [[B], [A]])), /not among/)
  })

  test("words quoted from the source — a comment's, a quiz card's, a relation's, those chosen for the wiki's inbox — are looked for in the text that replaces it", async () => {
    const old = await book([[A, B, C]], {
      fill(db) {
        db.prepare("INSERT INTO comment(id, segment_id, side, src_exact, body) VALUES (1, 1, 'source', 'first boat', 'which?')").run()
        db.prepare("INSERT INTO comment(id, segment_id, side, src_exact, body) VALUES (2, 2, 'source', 'the foreman', 'who?')").run()
        // a comment on the translation, and one on the whole paragraph, quote nothing of the source
        db.prepare("INSERT INTO comment(id, segment_id, side, src_exact, body) VALUES (3, 2, 'target', '번역의 구절', '?')").run()
        db.prepare("INSERT INTO comment(id, segment_id, side, body) VALUES (4, 3, 'source', 'whole')").run()
        db.prepare("INSERT INTO glossary(book_id, term, translation) VALUES (1, 'dock', ''), (1, 'owner', '')").run()
        db.prepare("INSERT INTO relation(id, book_id, from_term, to_term, label, segment_id, quote) VALUES (1, 1, 'dock', 'owner', 'belongs to', 2, 'for the owner')").run()
      },
      after: (db) => db.prepare("INSERT INTO wiki_inbox(id, kind, segment_id, src_exact, src_start, src_end) VALUES (1, 'note', 1, 'first boat', 0, 10)").run(),
    })
    const plan = planResync(old, await book([[A.replace("first boat", "first-boat"), B.replace("the foreman", "the mate"), C]]))
    assert.deepEqual(plan.quotes, [
      { table: "comment", id: 1, segmentId: 1, found: "marks" },
      { table: "comment", id: 2, segmentId: 2, found: "no" },
      { table: "relation", id: 1, segmentId: 2, found: "yes" },
      { table: "wiki_inbox", id: 1, segmentId: 1, found: "marks" },
    ])
  })

  test("the author's notes are paired by the words they quote; a note the translator worked on is never dropped", async () => {
    const old = await book([[A, B, C]], {
      notes: [
        { segment: 1, quote: "first boat", body: "See the harbour master's log for that week." },
        { segment: 2, quote: "a cargo like it", body: "The manifest is lost.", bodyTarget: "적하목록은 남아 있지 않다." },
        { segment: 3, quote: "customs shed", body: "Torn down in the flood.", tgt: "세관 창고" },
        { segment: 3, quote: "stacked along the wall", body: "The wall still stands behind the present market hall." },
        { segment: 3, kind: "translator", quote: "", body: "", bodyTarget: "역주", tgt: "창고" },
      ],
    })
    const next = await book([[A, B, C]], {
      notes: [
        { segment: 1, quote: "first boat", body: "See the harbour master’s log for that week." },
        { segment: 2, quote: "a cargo like it", body: "The manifest is lost." },
        { segment: 3, quote: "the price had been agreed", body: "At nine cents a bunch." },
        // the quoted words set differently: found by quote and body together
        { segment: 3, quote: "stacked along the walls", body: "The wall still stands behind the present market hall." },
      ],
    })
    assert.deepEqual(planResync(old, next).notes, [
      { do: "replace", oldId: 1, newId: 1 },
      { do: "replace", oldId: 2, newId: 2 },
      { do: "keep", oldId: 3 },
      { do: "replace", oldId: 4, newId: 4 },
      { do: "insert", newId: 3 },
    ])
    // without the translator's work on it, an author's note the new edition does not have is taken out
    const plain = await book([[A]], { notes: [{ segment: 1, quote: "first boat", body: "Gone in the new edition." }] })
    assert.deepEqual(planResync(plain, await book([[A]])).notes, [{ do: "remove", oldId: 1 }])
  })

  test("the plan says which two books it was made from", async () => {
    const old = await book([[A, B]])
    const next = await book([[A, C]])
    const plan = planResync(old, next)
    assert.match(plan.from.old, /^[0-9a-f]{64}$/)
    assert.equal(plan.from.old, planResync(old, await book([[A, C]])).from.old)
    assert.notEqual(plan.from.new, planResync(old, await book([[A, D]])).from.new)
  })

  // The real book and its new import (dev-data/reimport, made by hand from the publisher's PDF: not in every checkout).
  const IMPORT = process.env.FITZ_REIMPORT ?? resolve(import.meta.dirname, "../../dev-data/reimport/out/book.db")
  test("the real book: every paragraph of either book is in the plan once, and the pairs keep their order", { skip: !existsSync(IMPORT) && `no new import at ${IMPORT}` }, async () => {
    // the book as the app has it, as scripts/resync.ts plans on it: brought to this app's version first
    const old = new DatabaseSync((await bookCopy(dir, "migrated")).path, { readOnly: true })
    const next = new DatabaseSync(IMPORT, { readOnly: true })
    opened.push(old, next)
    const plan = planResync(old, next)
    const ids = (db: DatabaseSync) => db.prepare("SELECT id FROM segment ORDER BY id").all().map((r) => Number(r.id))
    const all = plan.chapters.flatMap((c) => c.steps)
    const olds = all.flatMap((s) => (s.do === "replace" || s.do === "keep" || s.do === "remove" ? [s.oldId] : s.do === "regroup" ? s.oldIds : []))
    const news = all.flatMap((s) => (s.do === "replace" || s.do === "insert" ? [s.newId] : s.do === "regroup" ? s.newIds : []))
    assert.deepEqual([...olds].sort((a, b) => a - b), ids(old))
    assert.deepEqual([...news].sort((a, b) => a - b), ids(next))
    // within a chapter both sides run in their own order
    const order = (db: DatabaseSync) => new Map(db.prepare("SELECT id, idx FROM segment").all().map((r) => [Number(r.id), Number(r.idx)]))
    const [oldIdx, newIdx] = [order(old), order(next)]
    for (const chapter of plan.chapters) {
      const rising = (xs: number[]) => xs.every((x, i) => i === 0 || xs[i - 1]! < x)
      assert.ok(rising(chapter.steps.flatMap((s) => (s.do === "replace" || s.do === "keep" || s.do === "remove" ? [oldIdx.get(s.oldId)!] : s.do === "regroup" ? s.oldIds.map((id) => oldIdx.get(id)!) : []))), `chapter ${chapter.idx}: the book's paragraphs in order`)
      assert.ok(rising(chapter.steps.flatMap((s) => (s.do === "replace" || s.do === "insert" ? [newIdx.get(s.newId)!] : s.do === "regroup" ? s.newIds.map((id) => newIdx.get(id)!) : []))), `chapter ${chapter.idx}: the new paragraphs in order`)
    }
    // no translation is planned away: a translated paragraph is replaced, regrouped or kept
    const translated = new Set(old.prepare("SELECT id FROM segment WHERE target_doc IS NOT NULL").all().map((r) => Number(r.id)))
    for (const s of all) if (s.do === "remove") assert.ok(!translated.has(s.oldId), `¶${s.oldId} is translated`)
    // most of the book is the same book
    assert.ok(all.filter((s) => s.do === "replace").length > ids(old).length * 0.9)
  })
})
