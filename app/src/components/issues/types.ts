// An issue: one thing that waits for the translator's judgment (docs/issues.md). The list reads them from where they
// are kept — a memo not done, a source that changed, an author's note with no place, what a check found — so this is
// the page's shape of one, until the server's reading (listIssues) gives it.
import type { MemoKind } from "@shared/protocol.ts"

export const ISSUE_KINDS = ["memo", "source", "note", "check"] as const
export type IssueKind = (typeof ISSUE_KINDS)[number]

/** Why a closed issue is closed: a memo done, a changed source looked at, or one left as it is. */
export type Closed = "done" | "seen" | "kept"

export interface Issue {
  /** Its name: memo:6, source:120, note:37, check:88:term:inspector. */
  key: string
  kind: IssueKind
  segmentId: number
  chapterId: number
  /** One line. */
  title: string
  /** A memo's: what it is about, and whether it leaves the app. */
  memoKind?: MemoKind | null
  external?: boolean
  /** The words it is on, where it is on some: a memo's, or the term a check found. Shown marked in the paragraph. */
  quote?: string
  /** The source's words it is about, to find where else the book has them. */
  words?: string
  state: "open" | "closed"
  closed?: Closed
  /** When it opened: YYYY-MM-DD. */
  at: string
}

/** How an issue of each kind is closed from the list, and the key that does it — Linear's triage keys: 1 takes it, 2
 *  turns it down. What is fixed in the paragraph instead (a note given its place, a translation written again) closes
 *  by itself. */
export const CLOSING: Record<IssueKind, { closed: Closed; label: string; key: "1" | "2" }> = {
  memo: { closed: "done", label: "Mark done", key: "1" },
  source: { closed: "seen", label: "Mark seen", key: "1" },
  note: { closed: "kept", label: "Leave as is", key: "2" },
  check: { closed: "kept", label: "Leave as is", key: "2" },
}

export const KIND_LABEL: Record<IssueKind, string> = { memo: "Memo", source: "Source changed", note: "Note without a place", check: "Check" }
export const CLOSED_LABEL: Record<Closed, string> = { done: "Done", seen: "Seen", kept: "Left as is" }

/** The issues a tab shows, of the kinds chosen, in the order given (the book's). */
export const shown = (issues: Issue[], tab: "open" | "closed", kinds: readonly IssueKind[]): Issue[] =>
  issues.filter((issue) => issue.state === tab && kinds.includes(issue.kind))
