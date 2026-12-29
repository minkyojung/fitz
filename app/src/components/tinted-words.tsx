import type { ComponentProps, ReactNode } from "react"

import { NoteWords } from "@/components/note-mark"
import { cn } from "@/lib/utils"

/** The words a translation memo is on, shaded in the memos' tint, as a highlighter would: a ground under them, nothing in
 *  their flow, so a term among them is marked as it was. Fainter once every memo on them is done; deeper while the memos
 *  are open from them. */
export function MemoWords({ done = false, className, ...props }: ComponentProps<"span"> & { done?: boolean }) {
  return (
    <span
      data-memo-words
      {...props}
      className={cn(
        "-mx-0.5 rounded-sm box-decoration-clone px-0.5",
        done ? "bg-memo/15 dark:bg-memo/10" : "bg-memo/25 dark:bg-memo/20",
        "data-popup-open:bg-memo/45 dark:data-popup-open:bg-memo/35",
        className,
      )}
    />
  )
}

/** Words under the shades laid over a text (DocText's `shade`): a note's, a memo's, or both, one ground over the other. A
 *  memo's words are drawn by `memo` where it is given — to open the memos from them — and shaded only otherwise. */
export function TintedWords({ tints, memo, children }: { tints: string[]; memo?: (words: ReactNode) => ReactNode; children: ReactNode }) {
  const memoed = tints.includes("memo") ? (memo ? memo(children) : <MemoWords>{children}</MemoWords>) : children
  return tints.includes("note") ? <NoteWords>{memoed}</NoteWords> : memoed
}
