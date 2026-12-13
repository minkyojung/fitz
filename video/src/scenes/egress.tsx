// What scene 6 draws, in both its versions: the book's scanned pages, which stay on the translator's Mac, and what
// leaves it for the model — text only, each piece written down first as server/agent/egress.ts writes it (when, what
// kind, how many bytes, its SHA-256). The pieces are the ones scene 3's question sends; the times and hashes are made
// up for the picture.
import { cn } from "cn"

import { book, segment, segments } from "../demo-book"
import { QUESTION } from "./scene-3"

/** One line of egress.jsonl, as the picture shows it. */
export interface Sent {
  at: string
  kind: string
  /** What went: its first words, for the picture (the log keeps no words, only their size and hash). */
  words: string
  bytes: number
  sha256: string
}

const bytesOf = (text: string) => new TextEncoder().encode(text).length
const ASKED = segment(11)
/** Where the translator is, as the note that goes with a message says it (docs/assistant.md §13). */
const WHERE = "Chapter 1. On screen: ¶10–¶12. Editing ¶11's translation."

export const SENT: Sent[] = [
  { at: "14:02:07.412", kind: "message", words: QUESTION, bytes: bytesOf(QUESTION), sha256: "3f9a1c0e57b2d4486e0f1c9a2b7d3e55c8a90f12de4b6a77c3e10f9d58d2e07b" },
  { at: "14:02:07.415", kind: "context", words: WHERE, bytes: bytesOf(WHERE), sha256: "b81e04a7c29d5f3360e8a1b4f7d20c9e6a35b18f04dc7e92a1f6b3c0d86c5a2c" },
  { at: "14:02:09.861", kind: "tool · read", words: `¶11 — ${ASKED.sourceText.slice(0, 40)}… ${ASKED.targetText!.slice(0, 22)}…`, bytes: 3412, sha256: "7cd2f9b30e5a14c8d6b9f27e3a018c4d5e6f7a8b9c0d1e2f3a4b5c6d7ea911e8" },
]

/** A hash as the picture shows it: its ends. */
export const shortHash = (sha256: string) => `${sha256.slice(0, 8)}…${sha256.slice(-6)}`

/** The paragraphs printed on a page of the book. */
const textOf = (page: number) =>
  segments
    .filter((s) => s.chapterId === 1 && s.pageStart <= page && s.pageEnd >= page)
    .map((s) => s.sourceText)
    .join("\n")

/** A page of the book as the scan has it: the running head, its number, and `lines` lines of its text, set as the book
 *  sets it — drawn from the book's own words, not an image (the scan stays on the Mac, and out of the repository). */
export function ScannedPage({ page, lines, className }: { page: number; lines: number; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-3 overflow-hidden rounded-[3px] bg-[oklch(0.975_0_0)] px-7 pt-6 pb-8 shadow-[0_1px_2px_rgb(0_0_0/0.12),0_8px_24px_rgb(0_0_0/0.10)] ring-1 ring-foreground/10", className)}>
      {/* the book's own heads: its title over a left-hand page, the chapter's over a right-hand one, the number outside */}
      <div lang="en" className={cn("flex justify-between gap-4 font-['Literata_Variable',serif] text-[9px] tracking-[0.12em] whitespace-nowrap text-foreground/50 uppercase", page % 2 && "flex-row-reverse")}>
        <span>{page}</span>
        <span className="truncate">{page % 2 ? "The Birth of an Industry" : book.title.replace(/^The /, "")}</span>
      </div>
      <p lang="en" className="overflow-hidden font-['Literata_Variable',serif] text-[10.5px]/[1.55] whitespace-pre-line text-foreground/70 [text-align:justify] [text-indent:1.5em] hyphens-auto" style={{ height: `${lines * 1.55}em` }}>
        {textOf(page)}
      </p>
    </div>
  )
}

/** A line of the log: when, what kind, how many bytes, its hash. */
export function LogLine({ sent, className }: { sent: Sent; className?: string }) {
  return (
    <div className={cn("grid grid-cols-[11rem_11rem_7rem_1fr] items-baseline gap-6 font-mono whitespace-nowrap tabular-nums", className)}>
      <span className="text-muted-foreground">{sent.at}</span>
      <span>{sent.kind}</span>
      <span className="text-right">{sent.bytes.toLocaleString("en")} B</span>
      <span className="text-muted-foreground">sha-256 {shortHash(sent.sha256)}</span>
    </div>
  )
}
