// Planning a book's move to another edition of its source — a new import of the same book from another PDF.
//
// The book keeps its paragraphs: their ids, and so their translations and everything that belongs to them. What the
// plan says is which paragraph of the new import takes the place of which paragraph's source, and what becomes of the
// paragraphs only one of the two has. Nothing is written here: both books are only read, and the same two books give
// the same plan. A person reads the plan before anything is done with it.
import { createHash } from "node:crypto"
import type { DatabaseSync } from "node:sqlite"

/** What the new text is to the old one: the same; the same words with other marks (accents, quotation marks, hyphens,
 *  spaces — what an OCR and a typeset PDF write differently); or other words. */
export type Change = "none" | "marks" | "words"

export type Step =
  /** The new paragraph's source takes the place of the old one's. `flag`: the words changed under a translation. */
  | { do: "replace"; oldId: number; newId: number; change: Change; flag: boolean }
  /** The same text, cut into paragraphs differently. How it is carried out is a person's decision. */
  | { do: "regroup"; oldIds: number[]; newIds: number[]; change: Change; flag: boolean }
  /** Only the new edition has it. */
  | { do: "insert"; newId: number }
  /** Only the book has it, and nothing belongs to it. */
  | { do: "remove"; oldId: number }
  /** Only the book has it, and it cannot go: something belongs to it. */
  | { do: "keep"; oldId: number; holds: string[] }

export type NoteStep =
  | { do: "replace"; oldId: number; newId: number }
  | { do: "insert"; newId: number }
  | { do: "remove"; oldId: number }
  /** The new edition has no such note, but the translator translated or placed this one. */
  | { do: "keep"; oldId: number }

export interface Plan {
  /** The two books the plan was made from: it holds for no others. */
  from: { old: string; new: string }
  /** The chapters as the new edition has them, in its order. `oldId` is null for one the book does not have yet (a
   *  preface the first import left out): all of it is put in. */
  chapters: { idx: number; oldId: number | null; newId: number; steps: Step[] }[]
  /** The author's notes of the two books. */
  notes: NoteStep[]
  /** Words quoted from a paragraph's source, and whether the text that replaces it still has them.
   *  `found`: as they are; "marks" — the same words with other marks (the quote will not be found as it is written);
   *  or not, which is also the answer where the paragraph is not simply replaced. */
  quotes: { table: "comment" | "drill_card" | "relation" | "wiki_evidence" | "wiki_inbox"; id: number; segmentId: number; found: "yes" | "marks" | "no" }[]
}

/** Below this two paragraphs are not the same paragraph. */
const PAIR = 0.6
/** A paragraph left over joins a pair beside it only if the pair is then at least this alike. */
const GROUP = 0.85
/** Tables whose rows belong to one paragraph, and keep it from being taken out. */
export const HOLDING = ["note", "comment", "relation", "segment_version", "agent_suggestion", "drill_card", "drill_pick", "wiki_evidence", "work_item", "wiki_inbox", "issue", "proposal"] as const

/** The words of a text, as they are compared: no accents, no case, nothing but letters and digits. */
export const words = (text: string): string[] => text.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/[a-z0-9]+/g) ?? []
/** Letters and digits only: "twenty-five", "twenty- five" and "twentyfive" are one. */
export const letters = (text: string): string => words(text).join("")

/** How alike two texts are, from 0 to 1: the words they share, counted as often as both have them. */
function alike(a: string[], b: string[]): number {
  if (!a.length || !b.length) return a.length === b.length ? 1 : 0
  const left = new Map<string, number>()
  for (const w of a) left.set(w, (left.get(w) ?? 0) + 1)
  let shared = 0
  for (const w of b) {
    const n = left.get(w)
    if (n) {
      shared++
      left.set(w, n - 1)
    }
  }
  return (2 * shared) / (a.length + b.length)
}

const change = (before: string, after: string): Change => (before === after ? "none" : letters(before) === letters(after) ? "marks" : "words")

interface Paragraph { id: number; text: string; words: string[]; translated: boolean }
interface Group { olds: Paragraph[]; news: Paragraph[] }

/** Two chapters' paragraphs paired one to one, both kept in their order (Needleman–Wunsch: the pairing that is most
 *  alike in all). A paragraph with no like on the other side stands alone. */
function align(olds: Paragraph[], news: Paragraph[]): Group[] {
  const n = olds.length
  const m = news.length
  const score = Array.from({ length: n + 1 }, () => new Float64Array(m + 1))
  // how each cell was reached: 0 a pair, 1 the old one alone, 2 the new one alone
  const came = Array.from({ length: n + 1 }, () => new Uint8Array(m + 1))
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      if (i === 0 && j === 0) continue
      let best = -Infinity
      let how = 1
      if (i > 0 && j > 0) {
        const s = alike(olds[i - 1]!.words, news[j - 1]!.words)
        if (s >= PAIR) {
          best = score[i - 1]![j - 1]! + s - PAIR
          how = 0
        }
      }
      if (i > 0 && score[i - 1]![j]! > best) {
        best = score[i - 1]![j]!
        how = 1
      }
      if (j > 0 && score[i]![j - 1]! > best) {
        best = score[i]![j - 1]!
        how = 2
      }
      score[i]![j] = best
      came[i]![j] = how
    }
  }
  const out: Group[] = []
  for (let i = n, j = m; i > 0 || j > 0; ) {
    const how = came[i]![j]!
    if (how === 0) out.push({ olds: [olds[--i]!], news: [news[--j]!] })
    else if (how === 1) out.push({ olds: [olds[--i]!], news: [] })
    else out.push({ olds: [], news: [news[--j]!] })
  }
  out.reverse()
  // between two pairs, what the book alone has comes before what the new edition alone has: one order, however the
  // pairing was reached
  const ordered: Group[] = []
  for (let k = 0; k < out.length; ) {
    let end = k
    while (end < out.length && !(out[end]!.olds.length && out[end]!.news.length)) end++
    const alone = out.slice(k, end)
    ordered.push(...alone.filter((g) => g.olds.length), ...alone.filter((g) => g.news.length))
    if (end < out.length) ordered.push(out[end]!)
    k = end + 1
  }
  return ordered
}

const joined = (paragraphs: Paragraph[]): string[] => paragraphs.flatMap((p) => p.words)
const likeness = (g: Group): number => alike(joined(g.olds), joined(g.news))

/** A paragraph left alone beside a pair is the rest of that pair when the pair is more alike with it than without: the
 *  new edition cut the paragraph in two, or joined two. Done until nothing more joins. */
function regroup(groups: Group[]): Group[] {
  const out = groups.map((g) => ({ olds: [...g.olds], news: [...g.news] }))
  for (let again = true; again; ) {
    again = false
    for (let k = 0; k < out.length; k++) {
      const alone = out[k]!
      if (alone.olds.length && alone.news.length) continue
      let best: { at: number; merged: Group; gain: number } | null = null
      for (const at of [k - 1, k + 1]) {
        const beside = out[at]
        if (!beside || !beside.olds.length || !beside.news.length) continue
        // the one before it ends with it, the one after it begins with it
        const merged = at < k ? { olds: [...beside.olds, ...alone.olds], news: [...beside.news, ...alone.news] } : { olds: [...alone.olds, ...beside.olds], news: [...alone.news, ...beside.news] }
        const gain = likeness(merged) - likeness(beside)
        if (gain > 0 && likeness(merged) >= GROUP && (!best || gain > best.gain)) best = { at, merged, gain }
      }
      if (!best) continue
      out[best.at] = best.merged
      out.splice(k, 1)
      again = true
      break
    }
  }
  return out
}

const paragraphs = (db: DatabaseSync, chapterId: number): Paragraph[] =>
  db.prepare("SELECT id, source_text, target_doc IS NOT NULL AS translated FROM segment WHERE chapter_id = ? ORDER BY idx").all(chapterId)
    .map((r) => ({ id: Number(r.id), text: String(r.source_text), words: words(String(r.source_text)), translated: r.translated === 1 }))

const chapters = (db: DatabaseSync) =>
  db.prepare("SELECT c.id, c.idx, c.title FROM chapter c WHERE c.book_id = (SELECT id FROM book ORDER BY id LIMIT 1) ORDER BY c.idx").all()
    .map((r) => ({ id: Number(r.id), idx: Number(r.idx), title: String(r.title) }))

/** What a book's paragraphs and author's notes are, as one number: another text, another number. */
export function fingerprint(db: DatabaseSync): string {
  const hash = createHash("sha256")
  for (const r of db.prepare("SELECT id, chapter_id, idx, source_text, target_text FROM segment ORDER BY id").all()) hash.update(JSON.stringify(Object.values(r)))
  for (const r of db.prepare("SELECT id, segment_id, kind, orig_quote, body_source, body_target, tgt_exact FROM note ORDER BY id").all()) hash.update(JSON.stringify(Object.values(r)))
  return hash.digest("hex")
}

/** What keeps a paragraph from being taken out. */
function holds(db: DatabaseSync, p: Paragraph): string[] {
  const out = p.translated ? ["translation"] : []
  for (const table of HOLDING) if (db.prepare(`SELECT 1 FROM ${table} WHERE segment_id = ? LIMIT 1`).get(p.id)) out.push(table)
  return out
}

interface Note { id: number; quote: string; quoted: string[]; body: string[]; worked: boolean }
const authorNotes = (db: DatabaseSync): Note[] =>
  db.prepare("SELECT id, orig_quote, body_source, body_target, tgt_exact FROM note WHERE kind = 'author' ORDER BY id").all().map((r) => ({
    id: Number(r.id),
    quote: letters(String(r.orig_quote ?? "")),
    quoted: words(String(r.orig_quote ?? "")),
    body: words(String(r.body_source ?? "")),
    // translated, or given its place in the translation
    worked: String(r.body_target ?? "").trim() !== "" || r.tgt_exact !== null,
  }))

/** The author's notes of the two books, paired by the words they quote; among notes that quote the same words, by
 *  what they say. Each new note pairs with one old note at most. */
function planNotes(old: DatabaseSync, next: DatabaseSync): NoteStep[] {
  const news = authorNotes(next)
  const taken = new Set<number>()
  const out: NoteStep[] = []
  const left: Note[] = []
  for (const note of authorNotes(old)) {
    let best: Note | null = null
    let bestScore = 0
    for (const candidate of news) {
      if (taken.has(candidate.id) || candidate.quote !== note.quote) continue
      const s = alike(note.body, candidate.body)
      if (s >= PAIR && s > bestScore) [best, bestScore] = [candidate, s]
    }
    if (best) {
      taken.add(best.id)
      out.push({ do: "replace", oldId: note.id, newId: best.id })
    } else left.push(note)
  }
  // then, where the quoted words were read or set differently, by quote and body together
  for (const note of left) {
    let best: Note | null = null
    let bestScore = 0
    for (const candidate of news) {
      if (taken.has(candidate.id)) continue
      const s = alike([...note.quoted, ...note.body], [...candidate.quoted, ...candidate.body])
      if (s >= GROUP && s > bestScore) [best, bestScore] = [candidate, s]
    }
    if (best) {
      taken.add(best.id)
      out.push({ do: "replace", oldId: note.id, newId: best.id })
    } else out.push({ do: note.worked ? "keep" : "remove", oldId: note.id })
  }
  out.sort((a, b) => ("oldId" in a ? a.oldId : Infinity) - ("oldId" in b ? b.oldId : Infinity))
  for (const note of news) if (!taken.has(note.id)) out.push({ do: "insert", newId: note.id })
  return out
}

/** Plan the move of `old` (the book) to the source `next` holds (a new import of the same book). Both are only read. */
export function planResync(old: DatabaseSync, next: DatabaseSync): Plan {
  const [oldChapters, newChapters] = [chapters(old), chapters(next)]
  // The book's chapters are looked for among the new edition's, in order. An edition may word a title differently
  // ("Swallowed", "Ate"), and may have chapters the book has not; a chapter of the book it has not is not planned.
  const pairs: { chapter: (typeof oldChapters)[number] | null; other: (typeof newChapters)[number] }[] = []
  let at = 0
  for (const chapter of oldChapters) {
    const found = newChapters.findIndex((other, k) => k >= at && alike(words(chapter.title), words(other.title)) >= PAIR)
    if (found === -1) throw new Error(`the book's chapter ${chapter.idx}, “${chapter.title}”, is not among the new import's chapters from “${newChapters[at]?.title ?? "its end"}” on: not the same book, or not imported the same way`)
    for (const other of newChapters.slice(at, found)) pairs.push({ chapter: null, other })
    pairs.push({ chapter, other: newChapters[found]! })
    at = found + 1
  }
  for (const other of newChapters.slice(at)) pairs.push({ chapter: null, other })
  const replacement = new Map<number, string>()
  const planned = pairs.map(({ chapter, other }) => {
    if (!chapter) return { idx: other.idx, oldId: null, newId: other.id, steps: paragraphs(next, other.id).map((p): Step => ({ do: "insert", newId: p.id })) }
    const steps: Step[] = []
    for (const g of regroup(align(paragraphs(old, chapter.id), paragraphs(next, other.id)))) {
      if (g.olds.length && g.news.length) {
        const [before, after] = [g.olds.map((p) => p.text).join(" "), g.news.map((p) => p.text).join(" ")]
        const what = change(before, after)
        const flag = what === "words" && g.olds.some((p) => p.translated)
        if (g.olds.length === 1 && g.news.length === 1) {
          replacement.set(g.olds[0]!.id, after)
          steps.push({ do: "replace", oldId: g.olds[0]!.id, newId: g.news[0]!.id, change: what, flag })
        } else steps.push({ do: "regroup", oldIds: g.olds.map((p) => p.id), newIds: g.news.map((p) => p.id), change: what, flag })
      } else if (g.news.length) steps.push({ do: "insert", newId: g.news[0]!.id })
      else {
        const held = holds(old, g.olds[0]!)
        steps.push(held.length ? { do: "keep", oldId: g.olds[0]!.id, holds: held } : { do: "remove", oldId: g.olds[0]!.id })
      }
    }
    return { idx: other.idx, oldId: chapter.id, newId: other.id, steps }
  })

  // a quiz card on a translation's wording (a challenge) quotes the translation, which stays
  const quoted = [
    ...old.prepare("SELECT 'comment' AS t, id, segment_id, src_exact AS quote FROM comment WHERE side = 'source' AND src_exact IS NOT NULL ORDER BY id").all(),
    ...old.prepare("SELECT 'drill_card' AS t, id, segment_id, quote FROM drill_card WHERE kind <> 'challenge' ORDER BY id").all(),
    ...old.prepare("SELECT 'relation' AS t, id, segment_id, quote FROM relation WHERE quote IS NOT NULL ORDER BY id").all(),
    ...old.prepare("SELECT 'wiki_evidence' AS t, id, segment_id, quote FROM wiki_evidence WHERE kind = 'book' ORDER BY id").all(),
    ...old.prepare("SELECT 'wiki_inbox' AS t, id, segment_id, src_exact AS quote FROM wiki_inbox WHERE src_exact IS NOT NULL ORDER BY id").all(),
  ]
  const quotes = quoted.map((r) => {
    const text = replacement.get(Number(r.segment_id)) ?? ""
    const found: Plan["quotes"][number]["found"] = text.includes(String(r.quote)) ? "yes" : letters(String(r.quote)) && letters(text).includes(letters(String(r.quote))) ? "marks" : "no"
    return { table: String(r.t) as Plan["quotes"][number]["table"], id: Number(r.id), segmentId: Number(r.segment_id), found }
  })

  return { from: { old: fingerprint(old), new: fingerprint(next) }, chapters: planned, notes: planNotes(old, next), quotes }
}
