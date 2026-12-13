// The demo book (demo/book.json, demo/glossary.json) as the app's components take it: its book, chapters, paragraphs,
// notes, memos and glossary in the protocol's shapes, made here as scripts/demo-book.ts makes them in a book — the same
// ids, statuses and anchors — without a database or a server. All the book's words in the video come from here.
import { makeAnchor } from "@shared/anchor.ts"
import { memosOf } from "@shared/memo-marks.ts"
import { notesOf } from "@shared/note-marks.ts"
import type { Book, Chapter, Doc, GlossaryTerm, Memo, MemoKind, Note, Segment } from "@shared/protocol.ts"

import bookJson from "../../demo/book.json"
import glossaryJson from "../../demo/glossary.json"

interface DemoParagraph {
  kind: Segment["kind"]
  pages: number[]
  text: string
  ko?: string
  typedInVideo?: string
  memos?: { side: "source" | "target"; words: string; kind: MemoKind; external: boolean; done: boolean; body: string }[]
}
interface DemoNote {
  n: number
  words: string
  page: number
  body: string
  ko?: string
  placedAt?: string
}
const DEMO = bookJson as { title: string; author: string; chapters: { title: string; paragraphs: DemoParagraph[]; notes: DemoNote[] }[] }

/** A paragraph's text as demo/book.json writes it, made the text the book holds: where its italics are (`_…_`), and
 *  where each footnote's marker stood (`[n]`). scripts/demo-book.ts's own rule (its `unmark`), which that file cannot
 *  give the page: it reads the disk as it is imported. */
function unmark(marked: string): { text: string; italics: [number, number][] } {
  let text = ""
  const italics: [number, number][] = []
  let open: number | null = null
  for (const [piece, n] of marked.matchAll(/_|\[(\d+)\]|[^_[]+|\[/g)) {
    if (piece === "_" && open === null) open = text.length
    else if (piece === "_") {
      italics.push([open!, text.length])
      open = null
    } else if (n === undefined) text += piece
  }
  return { text, italics }
}

/** A text as the editor keeps it: one paragraph, italic where it is marked. */
export function docOf(text: string, italics: [number, number][] = []): Doc {
  const content: { type: "text"; text: string; marks?: { type: string }[] }[] = []
  let at = 0
  for (const [from, to] of italics) {
    if (from > at) content.push({ type: "text", text: text.slice(at, from) })
    content.push({ type: "text", text: text.slice(from, to), marks: [{ type: "italic" }] })
    at = to
  }
  if (at < text.length) content.push({ type: "text", text: text.slice(at) })
  return { type: "doc", content: [{ type: "paragraph", ...(content.length ? { content } : {}) }] }
}

/** Where some words are in a text: they must be there, once — as the script that makes the book insists. */
function once(text: string, words: string): { start: number; end: number } {
  const start = text.indexOf(words)
  if (start < 0 || text.indexOf(words, start + 1) >= 0) throw new Error(`“${words}” is not there exactly once`)
  return { start, end: start + words.length }
}

export const book: Book = { id: 1, title: DEMO.title, author: DEMO.author }

/** Every paragraph, numbered through the book as the script numbers them (¶n of the book is segment n). */
const paragraphs = DEMO.chapters.flatMap((chapter, c) => chapter.paragraphs.map((p, idx) => ({ chapterId: c + 1, idx, p, ...unmark(p.text) }))).map((x, i) => ({ ...x, id: i + 1 }))

/** The paragraphs as the app has them: translated ones a draft, the rest untranslated; none checked against the scan. */
export const segments: Segment[] = paragraphs.map(({ id, chapterId, idx, p, text, italics }) => ({
  id,
  chapterId,
  idx,
  kind: p.kind,
  pageStart: p.pages[0]!,
  pageEnd: p.pages[1]!,
  sourceText: text,
  sourceDoc: docOf(text, italics),
  ocrText: text,
  boxes: [],
  targetText: p.ko ?? null,
  targetDoc: p.ko ? docOf(p.ko) : null,
  status: p.ko ? "draft" : "untranslated",
  verified: false,
  version: 1,
  drafts: { source: null, target: null },
  sourceBefore: null,
}))

export const segment = (id: number): Segment => {
  const found = segments.find((s) => s.id === id)
  if (!found) throw new Error(`the demo book has no ¶${id}`)
  return found
}

export const chapters: Chapter[] = DEMO.chapters.map((chapter, i) => {
  const of = segments.filter((s) => s.chapterId === i + 1)
  return { id: i + 1, idx: i, title: chapter.title, startPage: chapter.paragraphs[0]!.pages[0]!, segmentCount: of.length, translatedCount: of.filter((s) => s.targetDoc).length, confirmedCount: 0, verifiedCount: 0, sourceChangedCount: 0 }
})

/** The author's notes, each on the words just before its marker; the one the book has translated placed where it says. */
export const notes: Note[] = DEMO.chapters.flatMap((chapter, c) =>
  chapter.notes.map((n): Note => {
    const p = paragraphs.find((x) => x.chapterId === c + 1 && x.p.text.includes(`[${n.n}]`))
    if (!p) throw new Error(`footnote ${n.n} has no marker in chapter ${c + 1}`)
    const end = unmark(p.p.text.slice(0, p.p.text.indexOf(`[${n.n}]`))).text.length
    const placed = n.placedAt && p.p.ko ? once(p.p.ko, n.placedAt) : null
    return {
      id: n.n,
      segmentId: p.id,
      kind: "author",
      sourceAnchor: makeAnchor(p.text, end - n.words.length, end),
      targetAnchor: placed && p.p.ko ? makeAnchor(p.p.ko, placed.start, placed.end) : null,
      bodySource: n.body,
      body: n.ko ?? null,
      linked: true,
      page: n.page,
      quote: n.words,
    }
  }),
)

/** The memos, numbered in the order the script adds them. */
export const memos: Memo[] = paragraphs.flatMap(({ id, p, text }) => (p.memos ?? []).map((m) => ({ id, m, text: m.side === "source" ? text : p.ko! }))).map(({ id, m, text }, i) => {
  const at = once(text, m.words)
  return { id: i + 1, segmentId: id, side: m.side, anchor: makeAnchor(text, at.start, at.end), body: m.body, kind: m.kind, external: m.external, done: m.done, author: "translator", createdAt: "2026-12-12 09:00:00" }
})

export const glossary: GlossaryTerm[] = (glossaryJson as { term: string; translation: string; kind: GlossaryTerm["kind"] }[]).map((t) => ({ ...t, aliases: "" }))

/** The paragraph translated live in the video, and its Korean (kept in demo/ only: the book has it untranslated). */
export const typed = (() => {
  const live = paragraphs.find((x) => x.p.typedInVideo)
  if (!live) throw new Error("the demo book has no paragraph typed in the video")
  return { id: live.id, ko: live.p.typedInVideo! }
})()

/** A chapter's paragraphs with their notes and memos laid as the chapter's view lays them (chapter-view.tsx): each
 *  translation as `shown` says it is — the book's, unless a scene shows another. */
export function laidOut(chapterId: number, shown: (s: Segment) => Doc | null = (s) => s.targetDoc, more: { notes?: Note[]; memos?: Memo[] } = {}) {
  const of = segments.filter((s) => s.chapterId === chapterId)
  const sides = of.map((s) => ({ id: s.id, source: s.sourceDoc, target: shown(s) }))
  return { segments: of, shown, notes: notesOf(sides, more.notes ?? notes), memos: memosOf(sides, more.memos ?? memos) }
}
