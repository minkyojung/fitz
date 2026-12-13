import { ArrowRight02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { AbsoluteFill } from "remotion"

import { useFontsIn } from "../fonts"
import { Stage } from "../stage"
import { COUNTED, COUNTS, Corrected, Drafted, Layer, Reasoned, RECORDS } from "./layers"

/** 7, the other way · Every edit is a lesson. — In a row, as they came: Claude's draft, the translator's correction,
 *  the reason kept as a memo; under them the record they make — one row among the book's others — and along the
 *  bottom, the counts of the book being translated. */
export function Scene7b() {
  useFontsIn()
  return (
    <Stage>
      <AbsoluteFill>
        <div className="absolute top-[64px] right-[72px] left-[72px] flex items-start gap-5">
          <Layer what="Draft" who="Claude" className="w-[540px] [&_p]:text-[22px]/[1.7]">
            <Drafted />
          </Layer>
          <HugeiconsIcon icon={ArrowRight02Icon} strokeWidth={2} className="mt-24 size-8 shrink-0 text-foreground/40" />
          <Layer what="Correction" who="the translator" className="w-[540px] [&_p]:text-[22px]/[1.7]">
            <Corrected />
          </Layer>
          <HugeiconsIcon icon={ArrowRight02Icon} strokeWidth={2} className="mt-24 size-8 shrink-0 text-foreground/40" />
          <Layer what="Reason" who="a memo" className="w-[540px]">
            <Reasoned zoom={1.15} size={22} />
          </Layer>
        </div>
        {/* the record they make, among the others */}
        <div className="absolute top-[430px] right-[72px] left-[72px] flex flex-col">
          {RECORDS.map((r, i) => (
            <div key={r.at} className={i === 0 ? "-mx-5 grid grid-cols-[5rem_1.3fr_1fr_1.2fr] items-baseline gap-x-6 rounded-2xl bg-muted px-5 py-3.5" : "grid grid-cols-[5rem_1.3fr_1fr_1.2fr] items-baseline gap-x-6 border-b py-3"}>
              <span className="text-[20px] text-muted-foreground tabular-nums">{r.at}</span>
              <span lang="ko" className="truncate text-[22px]">
                {r.was !== "—" && <span className="text-muted-foreground line-through decoration-foreground/40">{r.was}</span>}
                {r.was !== "—" && " → "}
                {r.now}
              </span>
              <span className="text-[19px] text-muted-foreground">{r.by}</span>
              <span className="text-[19px] text-muted-foreground">{r.why}</span>
            </div>
          ))}
        </div>
        <div className="absolute right-[72px] bottom-[56px] left-[72px] flex items-end gap-16">
          {COUNTS.map((c) => (
            <div key={c.what} className="flex flex-col">
              <span className="text-[92px] leading-none font-semibold tracking-[-0.045em] tabular-nums">{c.n}</span>
              <span className="text-[22px] text-muted-foreground">{c.what}</span>
            </div>
          ))}
          <span className="ml-auto max-w-[16rem] pb-1 text-right text-[17px] text-muted-foreground">{COUNTED}</span>
        </div>
      </AbsoluteFill>
    </Stage>
  )
}
