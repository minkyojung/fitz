import type { ReactNode } from "react"
import { cn } from "cn"

/** The page's only two colours, each meaning what it means in the app: a note's blue and a memo's yellow, as grounds —
 *  the app's own (NoteWords, MemoWords). */
export const TINT = {
  note: "bg-note/10 dark:bg-note/20",
  memo: "bg-memo/25 dark:bg-memo/20",
} as const

export type Tint = keyof typeof TINT

/** Words shaded as the app shades the words a note or a memo is on. */
export function Shaded({ as, children }: { as: Tint; children: ReactNode }) {
  return <span className={cn("-mx-0.5 rounded-sm px-0.5 box-decoration-clone text-foreground", TINT[as])}>{children}</span>
}
