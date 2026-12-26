// A proposal laid on a text changed since it was made, as git merges two branches from where they parted
// (docs/proposals.md §4): what was there when it was proposed, what it proposes, and what is there now. Word by word:
// where the two changed different words, both stand; where they changed the same words, or one put words in where the
// other did, it is left to the translator. Read when it is asked, never kept: the answer changes as the text does. Pure,
// for the server and the page alike.
import { docText } from "./doc.ts"
import type { Doc } from "./protocol.ts"

/** What a proposal makes of the text there now: as it was proposed over (take what it proposes), the two laid together,
 *  or changed where it changes it. */
export type Merged<T> = { kind: "clean" } | { kind: "merged"; value: T } | { kind: "conflict" }

/** A run of words changed: the range of the first text it replaces, and what replaces it. */
interface Hunk {
  start: number
  end: number
  text: string
}

const tokens = (text: string) => text.match(/\S+\s*|\s+/g) ?? []

/** Where `after` differs from `before`, word by word, in `before`'s places. Words are compared with the spaces after
 *  them, unlike the word diff the page shows (shared/diff-text.ts): laid together, a space changed is not to be lost. */
function hunks(before: string, after: string): Hunk[] {
  const a = tokens(before)
  const b = tokens(after)
  const same = (x: string, y: string) => x === y
  const lcs = Array.from({ length: a.length + 1 }, () => new Uint32Array(b.length + 1))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) lcs[i]![j] = same(a[i]!, b[j]!) ? lcs[i + 1]![j + 1]! + 1 : Math.max(lcs[i + 1]![j]!, lcs[i]![j + 1]!)
  const out: Hunk[] = []
  let open: Hunk | null = null
  let at = 0
  for (let i = 0, j = 0; i < a.length || j < b.length; ) {
    if (i < a.length && j < b.length && same(a[i]!, b[j]!)) {
      if (open) out.push(open)
      open = null
      at += a[i++]!.length
      j++
    } else if (j < b.length && (i === a.length || lcs[i]![j + 1]! > lcs[i + 1]![j]!)) {
      open ??= { start: at, end: at, text: "" }
      open.text += b[j++]
    } else {
      open ??= { start: at, end: at, text: "" }
      at += a[i++]!.length
      open.end = at
    }
  }
  if (open) out.push(open)
  return out
}

const sameHunk = (x: Hunk, y: Hunk) => x.start === y.start && x.end === y.end && x.text === y.text

/** `after`'s changes to `before` laid on `current`. None of a text is none: a proposal over no text, or a text taken
 *  away since, has nothing to be laid on. */
export function mergeTexts(before: string | null, after: string, current: string | null): Merged<string> {
  if (current === before) return { kind: "clean" }
  if (before === null || current === null) return { kind: "conflict" }
  const proposed = hunks(before, after)
  const since = hunks(before, current)
  for (const p of proposed)
    for (const c of since) {
      // the same change made on both sides is made once
      if (sameHunk(p, c)) continue
      // words both changed, or words put in at one place by both: which comes first is not known
      if ((p.start < c.end && c.start < p.end) || (p.start === p.end && c.start === c.end && p.start === c.start)) return { kind: "conflict" }
    }
  // laid from the last to the first, so that each place is still where it was; of two at one place, the one that reaches
  // further first, so that words put in there come before what replaces the words after
  const all = [...since, ...proposed.filter((p) => !since.some((c) => sameHunk(p, c)))].sort((x, y) => y.start - x.start || y.end - x.end)
  let text = before
  for (const h of all) text = text.slice(0, h.start) + h.text + text.slice(h.end)
  return { kind: "merged", value: text }
}

const marked = (doc: Doc) => doc.content.some((p) => (p.content ?? []).some((n) => n.marks?.length))
/** A document as what it says: its paragraphs' words and their marks, however its pieces are cut. */
const said = (doc: Doc) => JSON.stringify(doc.content.map((p) => (p.content ?? []).map((n) => [n.text, (n.marks ?? []).map((m) => m.type)])))
/** A document of plain text, a paragraph a line. */
const plainDoc = (text: string): Doc => ({ type: "doc", content: text.split("\n").map((line) => ({ type: "paragraph", content: line ? [{ type: "text", text: line }] : [] })) })

/** A translation's: merged as its text, where none of the three has marks — italics would not be laid where they
 *  belong, and laid wrong is worse than left to the translator. */
export function mergeDocs(before: Doc | null, after: Doc, current: Doc | null): Merged<Doc> {
  if (before === null || current === null) return before === current ? { kind: "clean" } : { kind: "conflict" }
  if (said(before) === said(current) || (docText(before) === docText(current) && !marked(before) && !marked(current))) return { kind: "clean" }
  if (marked(before) || marked(after) || marked(current)) return { kind: "conflict" }
  const merged = mergeTexts(docText(before), docText(after), docText(current))
  return merged.kind === "merged" ? { kind: "merged", value: plainDoc(merged.value) } : merged
}
