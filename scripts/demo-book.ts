// The demo book: the opening of Ida M. Tarbell's The History of the Standard Oil Company (1904, in the public domain),
// so that fitz can be shown without the book the translator is working on. Its text, the Korean drafts, the glossary,
// the memos and the map of the scan are in demo/ (demo/README.md says where each came from). It is staged for the
// video's scenes (docs/demo.md §3): Chapter One's first paragraphs translated, the next left to be typed in the video
// (its Korean is in demo/ only), one author's note placed in its translation and the others not, three memos.
//
//   node scripts/demo-book.ts <dir>            make <dir>/book.db
//   node scripts/demo-book.ts <dir> --pages    and fetch the scanned pages from archive.org into <dir>/pages/
//
// The book is made at this app's book version, in place of a demo book there, never of another book; it needs no
// network, and opens without its pages (only the page viewer shows them). The pages already there are kept, so a run
// cut short is finished by the next. The app opens the book with FITZ_DB=<dir>/book.db. Nothing is made under a
// dev-data folder or ~/.fitz, where the real book lives.
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { basename, dirname, join, resolve, sep } from "node:path"
import { DatabaseSync } from "node:sqlite"

import { z } from "zod"

import { makeAnchor } from "../shared/anchor.ts"
import { GLOSSARY_KINDS, MemoKind, SEGMENT_KINDS } from "../shared/protocol.ts"
import { openBook } from "../server/book.ts"
import { openWriter } from "../server/commands.ts"
import { newBook } from "../server/testing.ts"

const Words = z.string().min(1)
const DemoMemo = z.strictObject({ side: z.enum(["source", "target"]), words: Words, kind: MemoKind, external: z.boolean(), done: z.boolean(), body: Words })
const DemoParagraph = z.strictObject({
  kind: z.enum(SEGMENT_KINDS),
  /** The printed pages it begins and ends on. */
  pages: z.tuple([z.int(), z.int()]),
  /** As the book prints it: italics between underscores, and each footnote's marker as [n] where the book has it. */
  text: Words,
  /** The translator's draft. */
  ko: Words.optional(),
  /** The Korean typed in the video: kept here, never put in the book. */
  typedInVideo: Words.optional(),
  memos: z.array(DemoMemo).optional(),
})
const DemoNote = z.strictObject({
  n: z.int(),
  /** The words of the source it is on: those just before its marker. */
  words: Words,
  /** The page the book prints it on. */
  page: z.int(),
  body: Words,
  /** Its translation, and the words of its paragraph's translation it is placed at. */
  ko: Words.optional(),
  placedAt: Words.optional(),
})
const DemoBook = z.strictObject({
  title: Words,
  author: Words,
  /** The scan on archive.org: the leaf (its file's number) each printed page is on. */
  scan: z.strictObject({ item: Words, leaves: z.record(z.string(), z.int()) }),
  chapters: z.array(z.strictObject({ title: Words, paragraphs: z.array(DemoParagraph).min(1), notes: z.array(DemoNote) })).min(1),
})
const DemoGlossary = z.array(z.strictObject({ term: Words, translation: Words, kind: z.enum(GLOSSARY_KINDS) }))

const DEMO_DIR = resolve(import.meta.dirname, "../demo")
export const DEMO = DemoBook.parse(JSON.parse(readFileSync(join(DEMO_DIR, "book.json"), "utf8")))
export const DEMO_GLOSSARY = DemoGlossary.parse(JSON.parse(readFileSync(join(DEMO_DIR, "glossary.json"), "utf8")))
/** What the demo book names as its source, and how a book in the way is known to be a demo book. */
export const DEMO_SOURCE = `https://archive.org/details/${DEMO.scan.item}`

/** A paragraph's text as demo/book.json writes it, made the text the book holds: where its italics are, and where
 *  each footnote's marker stood. */
export function unmark(marked: string): { text: string; italics: [number, number][]; markers: Map<number, number> } {
  let text = ""
  const italics: [number, number][] = []
  const markers = new Map<number, number>()
  let open: number | null = null
  for (const [piece, n] of marked.matchAll(/_|\[(\d+)\]|[^_[]+|\[/g)) {
    if (piece === "_" && open === null) open = text.length
    else if (piece === "_") {
      italics.push([open!, text.length])
      open = null
    } else if (n !== undefined) {
      if (markers.has(Number(n))) throw new Error(`footnote ${n}'s marker is there twice: ${marked.slice(0, 60)}`)
      markers.set(Number(n), text.length)
    } else text += piece
  }
  if (open !== null) throw new Error(`an italic is not closed: ${marked.slice(0, 60)}`)
  return { text, italics, markers }
}

const doc = (text: string, italics: [number, number][] = []) => {
  const content: { type: "text"; text: string; marks?: { type: "italic" }[] }[] = []
  let at = 0
  for (const [from, to] of italics) {
    if (from > at) content.push({ type: "text", text: text.slice(at, from) })
    content.push({ type: "text", text: text.slice(from, to), marks: [{ type: "italic" }] })
    at = to
  }
  if (at < text.length) content.push({ type: "text", text: text.slice(at) })
  return JSON.stringify({ type: "doc", content: [{ type: "paragraph", content }] })
}

/** Where some words are in a text: they must be there, once. */
const once = (text: string, words: string, what: string): { start: number; end: number } => {
  const start = text.indexOf(words)
  if (start < 0 || text.indexOf(words, start + 1) >= 0) throw new Error(`${what}: “${words}” is not there exactly once`)
  return { start, end: start + words.length }
}

/** The book's paragraphs and notes as they will be made, every reference in demo/ checked first. */
function plan() {
  let id = 0
  const paragraphs = DEMO.chapters.flatMap((chapter, c) =>
    chapter.paragraphs.map((paragraph, idx) => ({ id: ++id, chapterId: c + 1, idx, paragraph, ...unmark(paragraph.text) })),
  )
  for (const p of paragraphs) {
    const [from, to] = p.paragraph.pages
    if (from > to) throw new Error(`¶${p.id}: its pages run backwards`)
    for (let page = from; page <= to; page++) if (!(page in DEMO.scan.leaves)) throw new Error(`¶${p.id} is on p. ${page}, which demo/book.json has no leaf of`)
  }
  const notes = DEMO.chapters.flatMap((chapter, c) =>
    chapter.notes.map((note) => {
      const [p, ...more] = paragraphs.filter((q) => q.chapterId === c + 1 && q.markers.has(note.n))
      if (!p || more.length) throw new Error(`footnote ${note.n}'s marker is not in exactly one paragraph of chapter ${c + 1}`)
      const end = p.markers.get(note.n)!
      const start = end - note.words.length
      if (p.text.slice(start, end) !== note.words) throw new Error(`footnote ${note.n}: “${note.words}” is not just before its marker`)
      if ((note.ko === undefined) !== (note.placedAt === undefined)) throw new Error(`footnote ${note.n}: a placed note is translated, and one translated is placed`)
      if (note.placedAt && !p.paragraph.ko) throw new Error(`footnote ${note.n} is placed in ¶${p.id}, which has no translation`)
      return { note, segment: p, anchor: makeAnchor(p.text, start, end), placed: note.placedAt ? once(p.paragraph.ko!, note.placedAt, `footnote ${note.n}'s place`) : null }
    }),
  )
  for (const p of paragraphs)
    for (const n of p.markers.keys()) if (!notes.some((x) => x.note.n === n && x.segment === p)) throw new Error(`¶${p.id} has the marker of footnote ${n}, which is not in its chapter's notes`)
  const memos = paragraphs.flatMap((p) =>
    (p.paragraph.memos ?? []).map((memo) => {
      const text = memo.side === "source" ? p.text : p.paragraph.ko
      if (!text) throw new Error(`a memo of ¶${p.id} is on a translation it does not have`)
      return { memo, segment: p, at: once(text, memo.words, `a memo of ¶${p.id}`) }
    }),
  )
  const [live, ...others] = paragraphs.filter((p) => p.paragraph.typedInVideo)
  if (!live || others.length) throw new Error("demo/book.json has not exactly one paragraph typed in the video")
  if (live.paragraph.ko) throw new Error(`¶${live.id} is typed in the video, so it is not translated in the book`)
  const toPlace = notes.find((x) => x.segment === live && !x.placed)
  if (!toPlace) throw new Error(`¶${live.id}, typed in the video, has no note left to place in it`)
  if (notes.filter((x) => x.placed).length !== 1) throw new Error("demo/book.json has not exactly one note placed")
  return { paragraphs, notes, memos, live, toPlace }
}

export const pageFile = (page: number) => `page-${String(page).padStart(3, "0")}.png`

/** Why the demo book may not be made in `dir`, or null: never in a dev-data folder (the development copy of the
 *  translator's book, scripts/dev-data.sh) nor in ~/.fitz (the book itself), however the path is written or linked. */
export function refusal(dir: string, home = homedir()): string | null {
  const fitz = [join(home, ".fitz"), real(join(home, ".fitz"))].map((path) => path.toLowerCase())
  for (const path of [resolve(dir), real(dir)].map((path) => path.toLowerCase())) {
    if (path.split(sep).includes("dev-data")) return `${dir} is in a dev-data folder, where the development copy of the real book is`
    if (fitz.some((f) => path === f || path.startsWith(f + sep))) return `${dir} is in ~/.fitz, where the real book is`
  }
  return null
}
/** A path with every link followed in the part of it that exists. */
function real(path: string): string {
  let head = resolve(path)
  const rest: string[] = []
  while (!existsSync(head) && dirname(head) !== head) {
    rest.unshift(basename(head))
    head = dirname(head)
  }
  return join(realpathSync.native(head), ...rest)
}

const isDemoBook = (path: string) => {
  try {
    const db = new DatabaseSync(path, { readOnly: true })
    try {
      return db.prepare("SELECT source_pdf FROM book ORDER BY id LIMIT 1").get()?.source_pdf === DEMO_SOURCE
    } finally {
      db.close()
    }
  } catch {
    return false
  }
}

/** The demo book's rows in a book of the prototype's schema with its one book row (server/testing.ts's newBook): the
 *  chapters, the scan's pages, the paragraphs, the glossary and the author's notes — what an import would have left. */
export function fillDemo(db: DatabaseSync, { paragraphs, notes }: Pick<ReturnType<typeof plan>, "paragraphs" | "notes"> = plan()) {
  db.prepare("UPDATE book SET title = ?, author = ?, source_pdf = ? WHERE id = 1").run(DEMO.title, DEMO.author, DEMO_SOURCE)
  const chapter = db.prepare("INSERT INTO chapter(id, book_id, idx, title, start_page) VALUES (?, 1, ?, ?, ?)")
  DEMO.chapters.forEach((c, i) => chapter.run(i + 1, i, c.title, c.paragraphs[0]!.pages[0]))
  // the leaf stands for the place in the PDF: the demo book has the scan's leaves, and no PDF
  const page = db.prepare("INSERT INTO page(book_id, page_no, pdf_index, image_path) VALUES (1, ?, ?, ?)")
  for (const [no, leaf] of Object.entries(DEMO.scan.leaves)) page.run(Number(no), leaf, `pages/${pageFile(Number(no))}`)
  const segment = db.prepare("INSERT INTO segment(id, chapter_id, idx, kind, page_start, page_end, source_doc, source_text, ocr_text, target_doc, target_text, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)")
  for (const p of paragraphs) {
    const ko = p.paragraph.ko ?? null
    segment.run(p.id, p.chapterId, p.idx, p.paragraph.kind, ...p.paragraph.pages, doc(p.text, p.italics), p.text, p.text, ko && doc(ko), ko, ko ? "draft" : "untranslated")
  }
  const term = db.prepare("INSERT INTO glossary(book_id, term, translation, kind) VALUES (1, ?, ?, ?)")
  for (const t of DEMO_GLOSSARY) term.run(t.term, t.translation, t.kind)
  const note = db.prepare("INSERT INTO note(id, segment_id, kind, src_exact, src_prefix, src_suffix, src_start, src_end, orig_page, orig_quote, body_source, anchored) VALUES (?, ?, 'author', ?, ?, ?, ?, ?, ?, ?, ?, 1)")
  for (const { note: n, segment: p, anchor: a } of notes) note.run(n.n, p.id, a.exact, a.prefix, a.suffix, a.start, a.end, n.page, n.words, n.body)
}

/** Make the demo book at `dir`/book.db, in place of the demo book there; what was made, as the book reads it back. */
export async function makeDemoBook(dir: string) {
  const why = refusal(dir)
  if (why) throw new Error(`not made: ${why}`)
  const path = join(resolve(dir), "book.db")
  if (existsSync(path) && !isDemoBook(path)) throw new Error(`not made: ${path} is there and is not a demo book; nothing is written over it`)
  const { paragraphs, notes, memos, live, toPlace } = plan()
  mkdirSync(dirname(path), { recursive: true })
  // made beside its place and moved in whole: a book that fails to be made leaves the one there as it was
  const work = mkdtempSync(join(dirname(path), ".demo-book-"))
  try {
    const made = join(work, "book.db")
    await newBook(made, (db) => fillDemo(db, { paragraphs, notes }))

    // the translator's work, through the commands the app runs; then what was made, as the app reads it back
    const writer = openWriter(made)
    const reader = openBook(made)
    let summary
    try {
      const version = (id: number) => reader.getSegments([id])[0]!.version
      for (const { note, segment, placed } of notes)
        if (placed) writer.execute("setNote", { id: note.n, body: note.ko, at: { ...placed, expectVersion: version(segment.id) } })
      for (const { memo, segment, at } of memos) {
        const { id } = writer.execute("addMemo", { segmentId: segment.id, side: memo.side, at: { ...at, expectVersion: version(segment.id) }, body: memo.body, kind: memo.kind, external: memo.external }) as { id: number }
        if (memo.done) writer.execute("setMemo", { id, done: true })
      }
      const chapters = reader.listChapters()
      const allNotes = chapters.flatMap((c) => reader.listNotes(c.id))
      const allMemos = chapters.flatMap((c) => reader.listMemos(c.id))
      summary = {
        book: path,
        chapters: chapters.length,
        paragraphs: chapters.reduce((n, c) => n + c.segmentCount, 0),
        translated: chapters.reduce((n, c) => n + c.translatedCount, 0),
        notes: { author: allNotes.filter((n) => n.kind === "author").length, placed: allNotes.filter((n) => n.targetAnchor).length },
        glossary: reader.listGlossary().length,
        memos: Object.fromEntries(MemoKind.options.map((kind) => [kind, allMemos.filter((m) => m.kind === kind).length])),
        typedInVideo: { paragraph: live.id, begins: live.text.slice(0, 60) },
        placedInVideo: { note: toPlace.note.n, paragraph: live.id, words: toPlace.note.words },
      }
    } finally {
      // the writer last: the last connection to close puts the write-ahead log into the file and takes it away
      reader.close()
      writer.close()
    }
    for (const beside of ["-wal", "-shm"]) if (existsSync(made + beside)) throw new Error(`${made}${beside} is still there after the book was closed`)
    for (const beside of ["-wal", "-shm"]) rmSync(path + beside, { force: true })
    renameSync(made, path)
    return summary
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
/** A leaf of the scan from archive.org's image service: 1000 pixels wide, in grey, as a PNG (the app shows PNGs only). */
const leafUrl = (item: string, leaf: number) =>
  `https://iiif.archive.org/image/iiif/3/${item}%2f${item}_jp2.zip%2f${item}_jp2%2f${item}_${String(leaf).padStart(4, "0")}.jp2/full/1000,/0/gray.png`

/** How long one page may take to come: archive.org makes each picture when asked, in a few seconds when it is well. */
const PAGE_TIMEOUT_MS = 60_000

/** Fetch the scanned pages into `dir`/pages, one at a time; a page already there is kept. */
async function fetchPages(dir: string): Promise<{ fetched: number; kept: number }> {
  const pagesDir = join(dir, "pages")
  mkdirSync(pagesDir, { recursive: true })
  let fetched = 0
  let kept = 0
  for (const [no, leaf] of Object.entries(DEMO.scan.leaves)) {
    const file = join(pagesDir, pageFile(Number(no)))
    if (existsSync(file)) {
      kept++
      continue
    }
    const failed = (why: string) => new Error(`p. ${no} (leaf ${leaf} of archive.org's ${DEMO.scan.item}): ${why}`)
    let response: Response
    let bytes: Buffer
    try {
      response = await fetch(leafUrl(DEMO.scan.item, leaf), { signal: AbortSignal.timeout(PAGE_TIMEOUT_MS) })
      bytes = Buffer.from(await response.arrayBuffer())
    } catch (e) {
      const cause = e instanceof Error ? (e.cause instanceof Error ? e.cause.message : e.message) : String(e)
      throw failed(e instanceof Error && e.name === "TimeoutError" ? `no answer within ${PAGE_TIMEOUT_MS / 1000} s` : `it could not be fetched (${cause})`)
    }
    if (!response.ok) throw failed(`archive.org answered ${response.status}`)
    if (!bytes.subarray(0, PNG.length).equals(PNG)) throw failed("what came is not a PNG")
    // written beside and moved in: a page that is there is whole
    writeFileSync(`${file}.partial`, bytes)
    renameSync(`${file}.partial`, file)
    fetched++
  }
  return { fetched, kept }
}

if (import.meta.main) {
  const args = process.argv.slice(2)
  const pagesToo = args.includes("--pages")
  const [dirArg, ...rest] = args.filter((a) => a !== "--pages")
  if (!dirArg || rest.length || dirArg.startsWith("-")) {
    console.error("usage: node scripts/demo-book.ts <dir> [--pages]")
    process.exit(2)
  }
  const dir = resolve(dirArg)
  let made
  try {
    made = await makeDemoBook(dir)
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e))
    process.exit(1)
  }
  console.log(JSON.stringify(made, null, 2))
  const pages = Object.keys(DEMO.scan.leaves).length
  if (!pagesToo) console.log(`the scan's ${pages} pages were not fetched: the book opens without them (--pages fetches them from archive.org)`)
  else {
    console.log(`the scan's ${pages} pages, from archive.org into ${join(dir, "pages")} …`)
    try {
      const { fetched, kept } = await fetchPages(dir)
      console.log(`pages: ${pages} (${fetched} fetched, ${kept} already there)`)
    } catch (e) {
      console.error(`the book is made, but not all its pages are there: ${e instanceof Error ? e.message : String(e)}. Run again with --pages to fetch the rest.`)
      process.exit(1)
    }
  }
}
