// A chapter's translation memos as they are shaded and listed (docs/understanding.md §2.2): each on the words it was put
// at, looked for by its stored anchor in its side's text as it is now (shared/anchor.ts) — the anchor is the truth of
// where, and the text may have changed since. Nothing is drawn as text: the words are shaded (shared/text-layers.ts).
// Pure.
import { locateAnchor } from "./anchor.ts"
import { docText } from "./doc.ts"
import type { Doc, Memo } from "./protocol.ts"
import type { Shade } from "./text-layers.ts"

/** A memo of a paragraph, as it is listed. */
export interface MemoInPlace {
  memo: Memo
  /** Where its words are now, in its side's text; null when it is on the paragraph alone, or its words are gone. */
  at: { start: number; end: number } | null
  /** It was on some words, and they are not in its side's text any more (or that side is not there). */
  gone: boolean
}

/** Each paragraph's memos in the order they are read — the source's before the translation's, each by where it is; those
 *  on no words (on the paragraph alone, or gone) after — and the shades to lay on each side. `paragraphs` in the
 *  chapter's order, each with its source and the translation shown. */
export function memosOf(paragraphs: { id: number; source: Doc; target: Doc | null }[], memos: Memo[]): Map<number, { memos: MemoInPlace[]; source: Shade[]; target: Shade[] }> {
  const ofParagraph = new Map<number, Memo[]>()
  for (const memo of memos) ofParagraph.set(memo.segmentId, [...(ofParagraph.get(memo.segmentId) ?? []), memo])
  const laid = new Map<number, { memos: MemoInPlace[]; source: Shade[]; target: Shade[] }>()
  for (const { id, source, target } of paragraphs) {
    const texts = { source: docText(source), target: target ? docText(target) : null }
    const inPlace = (ofParagraph.get(id) ?? []).map((memo): MemoInPlace => {
      const text = texts[memo.side]
      const at = memo.anchor && text !== null ? locateAnchor(text, memo.anchor) : null
      return { memo, at, gone: memo.anchor !== null && at === null }
    })
    const side = (m: MemoInPlace) => (m.memo.side === "source" ? 0 : 1)
    inPlace.sort((a, b) => (a.at === null ? 1 : 0) - (b.at === null ? 1 : 0) || side(a) - side(b) || (a.at?.start ?? 0) - (b.at?.start ?? 0) || a.memo.id - b.memo.id)
    const shades = (of: Memo["side"]) => inPlace.flatMap((m) => (m.memo.side === of && m.at ? [{ ...m.at, tint: "memo" }] : []))
    laid.set(id, { memos: inPlace, source: shades("source"), target: shades("target") })
  }
  return laid
}

/** The memos of `side` on some of the words at `at` (offsets into that side's text, as a shade's), as they are listed:
 *  those a press on the words drawn there opens. */
export function memosOver(placed: MemoInPlace[], side: Memo["side"], at: { start: number; end: number }): MemoInPlace[] {
  return placed.filter((m) => m.memo.side === side && m.at !== null && m.at.start < at.end && at.start < m.at.end)
}
