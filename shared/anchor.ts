// Where some words are in a text that may have changed since they were chosen: W3C Web Annotation style text anchors.
// Notes (and comments) are placed by them, and the stored anchor is the truth of where (docs/data-contract.md §4). One
// algorithm for the server, which makes them, and the page, which draws them; it is the prototype's. Pure.

/** Some words of a text, a little of what is around them, and where they were when they were chosen. */
export interface Anchor {
  exact: string
  prefix: string
  suffix: string
  start: number
  end: number
}

/** Characters kept of what is on each side. */
const CONTEXT = 32

export const makeAnchor = (text: string, start: number, end: number): Anchor => ({
  exact: text.slice(start, end),
  prefix: text.slice(Math.max(0, start - CONTEXT), start),
  suffix: text.slice(end, end + CONTEXT),
  start,
  end,
})

/** Where the words are in the text now: where they were; or else the occurrence whose surroundings are most like theirs,
 *  the nearest to where they were among those alike. null when they are not there: nothing is guessed. */
export function locateAnchor(text: string, anchor: Anchor): { start: number; end: number } | null {
  if (!anchor.exact) return null
  if (text.slice(anchor.start, anchor.end) === anchor.exact) return { start: anchor.start, end: anchor.end }
  const found: number[] = []
  for (let at = text.indexOf(anchor.exact); at !== -1; at = text.indexOf(anchor.exact, at + 1)) found.push(at)
  if (!found.length) return null
  const score = (at: number) => {
    const before = text.slice(Math.max(0, at - anchor.prefix.length), at)
    const after = text.slice(at + anchor.exact.length, at + anchor.exact.length + anchor.suffix.length)
    return commonEnd(before, anchor.prefix) + commonStart(after, anchor.suffix) - Math.abs(at - anchor.start) / 1000
  }
  const best = found.reduce((a, b) => (score(b) > score(a) ? b : a))
  return { start: best, end: best + anchor.exact.length }
}

function commonStart(a: string, b: string): number {
  let n = 0
  while (n < a.length && n < b.length && a[n] === b[n]) n++
  return n
}
function commonEnd(a: string, b: string): number {
  let n = 0
  while (n < a.length && n < b.length && a[a.length - 1 - n] === b[b.length - 1 - n]) n++
  return n
}
