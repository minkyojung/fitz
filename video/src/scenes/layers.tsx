// What scene 7 draws, in both its versions: one paragraph's three layers — the AI's draft, the translator's correction,
// the reason kept as a memo — from the demo book's ¶6, whose memo says what the draft had and why it was changed; the
// records such layers make, paragraph by paragraph; and the real counts of the book being translated.
import { cn } from "cn"
import type { ReactNode } from "react"

import { memosOf } from "@shared/memo-marks.ts"

import { MemoList } from "@/components/memo-list"
import { MemoWords } from "@/components/tinted-words"

import { memos, segment } from "../demo-book"

const P6 = segment(6)
const MEMO = memos.find((m) => m.segmentId === P6.id)!
/** The words the translator put, and what the draft had there (the memo says it: “특허약 식으로”, word for word). */
const PUT = "약장수 광고 투 그대로"
const HAD = "특허약 식으로"
/** The sentence of ¶6's translation the memo is in. */
const SENTENCE = P6.targetText!.split(/(?<=[.!?])\s+/).find((s) => s.includes(PUT))
if (!SENTENCE || !MEMO.anchor || !PUT.startsWith(MEMO.anchor.exact)) throw new Error("¶6's translation no longer has the words scene 7 shows")
const [BEFORE, AFTER] = SENTENCE.split(PUT) as [string, string]
/** The English it translates. */
export const SOURCE = P6.sourceText.split(/(?<=[.!?])\s+/).find((s) => s.includes("patent-medicine style"))!

/** One of the three layers: what it is, who made it, and what it holds, in the app's type. */
export function Layer({ what, who, children, className }: { what: string; who: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-col gap-3 rounded-[22px] bg-background px-8 py-6 shadow-[0_1px_2px_rgb(0_0_0/0.08),0_10px_30px_rgb(0_0_0/0.08)] ring-1 ring-foreground/10", className)}>
      <div className="flex items-baseline gap-2 text-[19px]">
        <span className="font-semibold">{what}</span>
        <span className="text-muted-foreground">· {who}</span>
      </div>
      {children}
    </div>
  )
}

/** The sentence as Claude drafted it. */
export function Drafted() {
  return (
    <p lang="ko" className="reading max-w-none text-[26px]/[1.7]">
      {BEFORE}
      {HAD}
      {AFTER}
    </p>
  )
}

/** The sentence as the translator corrected it: what was taken out struck through, what was put in marked — as the
 *  app's word diff marks them, in grey (the video's colours are the notes' and the memos'). */
export function Corrected() {
  return (
    <p lang="ko" className="reading max-w-none text-[26px]/[1.7]">
      {BEFORE}
      <del className="text-muted-foreground decoration-foreground/50">{HAD}</del> <ins className="bg-primary/10 no-underline">{PUT}</ins>
      {AFTER}
    </p>
  )
}

/** The reason: the words it is on, shaded in the memos' yellow where the sentence has them (a few words either side),
 *  and the memo itself, as the paragraph lists it — the app's own MemoWords and MemoList, at `zoom` times their size. */
export function Reasoned({ zoom = 1.6, size = 26 }: { zoom?: number; size?: number }) {
  const laid = memosOf([{ id: P6.id, source: P6.sourceDoc, target: P6.targetDoc }], [MEMO]).get(P6.id)!
  // the memo is on the first words put in
  const words = MEMO.anchor!.exact
  return (
    <div className="flex flex-col gap-3">
      <p lang="ko" className="reading max-w-none" style={{ fontSize: size, lineHeight: 1.7 }}>
        …{BEFORE.trimEnd().split(" ").at(-1)} <MemoWords>{words}</MemoWords>
        {PUT.slice(words.length)}
        {AFTER.split(" ").slice(0, 3).join(" ")}…
      </p>
      <div style={{ zoom }}>
        <MemoList memos={laid.memos} onChanged={() => {}} />
      </div>
    </div>
  )
}

/** The demo book's other changes and reasons, as records like ¶6's: paragraph, what was there, what is there now, by
 *  whom, and the reason kept, if any. */
export const RECORDS: { at: string; was: string; now: string; by: string; why: string }[] = [
  { at: "¶6", was: HAD, now: PUT, by: "translator", why: "memo · wording · decided" },
  { at: "¶11", was: "몹시 어려웠고 오래 늦어졌다", now: "번번이 난관에 부딪혔고 좀처럼…", by: "Agent, allowed", why: "—" },
  { at: "¶7", was: "—", now: "등불 기름의 원료로 치면", by: "translator", why: "memo · meaning · for the editor" },
  { at: "¶10", was: "—", now: "나이 마흔의 그는", by: "translator", why: "memo · fact · to check" },
  { at: "¶12", was: "—", now: "스프링 폴로²", by: "translator", why: "note 2 placed" },
]

/** The book being translated, counted 2026-12-12 (scripts/edit-stats.ts: its numbers, never its words). */
export const COUNTS = [
  { n: 579, what: "changes by the translator" },
  { n: 300, what: "by the agent" },
  { n: 508, what: "versions saved" },
  { n: 32, what: "memos" },
]
export const COUNTED = "Counted in the book being translated, 12 December 2026."
