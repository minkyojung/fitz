import { ArrowRight02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { AbsoluteFill } from "remotion"

import { useFontsIn } from "../fonts"
import { Stage } from "../stage"
import { LogLine, ScannedPage, SENT } from "./egress"

/** 6, one way · The manuscript never leaves the desk. — Across: on the left, inside the line of the translator's Mac,
 *  the book's scanned pages, staying; crossing the line to Claude on the right, only lines of text — the question,
 *  where the translator is, the paragraph Claude read — and under it all, each crossing written down as it went. */
export function Scene6a() {
  useFontsIn()
  return (
    <Stage>
      <AbsoluteFill>
        {/* the Mac: its line, the pages inside it */}
        <div className="absolute top-[96px] left-[96px] h-[600px] w-[880px] rounded-[32px] border-2 border-foreground/15">
          <span className="absolute top-8 left-10 text-[30px] font-semibold tracking-[-0.02em]">This Mac</span>
          <ScannedPage page={10} lines={20} className="absolute top-[100px] left-[70px] w-[290px] -rotate-6" />
          <ScannedPage page={11} lines={20} className="absolute top-[84px] left-[230px] w-[290px] -rotate-1" />
          <span className="absolute bottom-8 left-10 text-[22px] text-muted-foreground">The book’s PDF and its pages</span>
        </div>
        {/* what crosses it: text, and only text */}
        <div className="absolute top-[210px] left-[660px] flex flex-col gap-9">
          {SENT.map((sent) => (
            <div key={sent.kind} className="flex items-center gap-4">
              <div className="flex w-[720px] flex-col gap-1 rounded-2xl bg-background px-6 py-3.5 shadow-[0_1px_2px_rgb(0_0_0/0.08),0_6px_20px_rgb(0_0_0/0.07)] ring-1 ring-foreground/10">
                <span className="text-[17px] font-medium text-muted-foreground">{sent.kind}</span>
                <span lang={sent.kind === "tool · read" ? "ko" : "en"} className="truncate text-[24px] tracking-[-0.01em]">
                  {sent.words}
                </span>
              </div>
              <HugeiconsIcon icon={ArrowRight02Icon} strokeWidth={2} className="size-9 shrink-0 text-foreground/40" />
            </div>
          ))}
        </div>
        <div className="absolute top-[288px] left-[1500px] flex h-[220px] w-[220px] items-center justify-center rounded-full border-2 border-foreground/15">
          <span className="text-[34px] font-semibold tracking-[-0.02em]">Claude</span>
        </div>
        {/* the record of each, written before it went */}
        <div className="absolute right-[96px] bottom-[72px] left-[96px] flex flex-col gap-3 rounded-[24px] bg-muted px-10 py-7">
          <span className="text-[20px] font-medium text-muted-foreground">egress.jsonl — what left, written down before it left</span>
          {SENT.map((sent) => (
            <LogLine key={sent.kind} sent={sent} className="text-[24px]" />
          ))}
        </div>
      </AbsoluteFill>
    </Stage>
  )
}
