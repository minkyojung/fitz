import { ArrowRight02Icon, LockIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { AbsoluteFill } from "remotion"

import { useFontsIn } from "../fonts"
import { Stage } from "../stage"
import { LogLine, ScannedPage, SENT } from "./egress"

/** 6, the other way · The manuscript never leaves the desk. — The page and the record: on the left, one of the book's
 *  scanned pages, large, behind the line of the translator's Mac, with nothing leaving it; on the right, past the line,
 *  each piece of text that went — and under it, the line the app wrote of it before it went. */
export function Scene6b() {
  useFontsIn()
  return (
    <Stage>
      <AbsoluteFill>
        <div className="absolute top-[72px] left-[96px] flex items-center gap-3 text-[26px] font-semibold tracking-[-0.02em]">
          <HugeiconsIcon icon={LockIcon} strokeWidth={2} className="size-7" />
          Stays on this Mac
        </div>
        {/* a picture of the page, as large as the frame holds it */}
        <ScannedPage page={10} lines={21} className="absolute top-[150px] left-[150px] w-[300px] origin-top-left scale-200" />
        {/* the line of the Mac */}
        <div className="absolute top-[56px] bottom-[56px] left-[880px] border-l-2 border-dashed border-foreground/20" />
        <div className="absolute top-[72px] left-[960px] text-[26px] font-semibold tracking-[-0.02em]">Went to the agent, as text</div>
        <div className="absolute top-[150px] right-[96px] left-[960px] flex flex-col">
          {SENT.map((sent) => (
            <div key={sent.kind} className="relative flex flex-col gap-3 border-b py-8 first:pt-0">
              {/* it crossed the line */}
              <HugeiconsIcon icon={ArrowRight02Icon} strokeWidth={2} className="absolute top-[calc(50%-1.25rem)] -left-[100px] size-10 text-foreground/40" />
              <span className="text-[19px] font-medium text-muted-foreground">{sent.kind}</span>
              <span lang={sent.kind === "tool · read" ? "ko" : "en"} className="line-clamp-2 text-[30px]/[1.35] tracking-[-0.015em]">
                {sent.words}
              </span>
              <LogLine sent={sent} className="mt-1 grid-cols-[9.5rem_9rem_6rem_1fr] gap-4 text-[19px]" />
            </div>
          ))}
          <span className="pt-6 text-[20px] text-muted-foreground">Each written to egress.jsonl before it left: when, what kind, how many bytes, its SHA-256. Never the words.</span>
        </div>
      </AbsoluteFill>
    </Stage>
  )
}
