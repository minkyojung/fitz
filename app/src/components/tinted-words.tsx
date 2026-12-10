import type { ReactNode } from "react"

import { NoteWords } from "@/components/note-mark"

/** The words a translation memo is on, shaded in the memos' tint, as a highlighter would: a ground under them, nothing in
 *  their flow, so a term among them is marked as it was. */
export function MemoWords({ children }: { children: ReactNode }) {
  return <span data-memo-words className="-mx-0.5 rounded-sm bg-memo/25 box-decoration-clone px-0.5 dark:bg-memo/20">{children}</span>
}

/** Words under the shades laid over a text (DocText's `shade`): a note's, a memo's, or both, one ground over the other. */
export function TintedWords({ tints, children }: { tints: string[]; children: ReactNode }) {
  const memo = tints.includes("memo") ? <MemoWords>{children}</MemoWords> : children
  return tints.includes("note") ? <NoteWords>{memo}</NoteWords> : memo
}
