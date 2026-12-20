// Where the translator has been in the window, to go back and forward as a browser does (nav-history.test.ts): the
// places in the order they were gone to, and which is now. Kept in the window's memory, not the browser's history:
// the shell opens the page again on a server's restart, and that history would take the page itself back
// (docs/view-state.md keeps the place out of the URL for the same reason). Types only from elsewhere: Node runs the
// test without the page's import aliases.
import type { View } from "@shared/protocol.ts"

export interface History {
  /** The places gone to, the oldest first. */
  entries: View[]
  /** Which of them is now. */
  at: number
}

/** The most places kept: the oldest go first. */
export const HISTORY_MAX = 100

export const historyOf = (now: View): History => ({ entries: [now], at: 0 })

/** The same place, as going back is concerned: the glossary or the conversation, whatever chapter is behind them; a
 *  chapter, at the same stage. Where in it the translator was (segmentId) is not another place. */
export const samePlace = (a: View, b: View): boolean =>
  a.middle === b.middle && (a.middle !== "chapter" || (a.stage === b.stage && a.chapterId === b.chapterId))

/** Gone to `next`: after where the translator is now, and what was forward of it is let go — unless it is where they
 *  are already, which is then only brought up to date. */
export function visit(history: History, next: View): History {
  const now = history.entries[history.at]!
  if (samePlace(now, next)) return { ...history, entries: history.entries.with(history.at, next) }
  const entries = [...history.entries.slice(0, history.at + 1), next].slice(-HISTORY_MAX)
  return { entries, at: entries.length - 1 }
}

/** Moved on from where the translator is without going elsewhere (reading on into the next chapter in review): the
 *  place they are at is this one now, and no other is added. */
export function replace(history: History, now: View): History {
  return { ...history, entries: history.entries.with(history.at, now) }
}

/** Where the translator was in the place they are leaving: the paragraph to come back to. */
export function leave(history: History, segmentId: number | null): History {
  const now = history.entries[history.at]!
  return now.segmentId === segmentId ? history : { ...history, entries: history.entries.with(history.at, { ...now, segmentId }) }
}

/** The place before or after this one, if there is one: this history moved there, and the place. */
export function step(history: History, by: -1 | 1): { history: History; view: View } | null {
  const at = history.at + by
  const view = history.entries[at]
  return view ? { history: { ...history, at }, view } : null
}

export const canBack = (history: History): boolean => history.at > 0
export const canForward = (history: History): boolean => history.at < history.entries.length - 1
