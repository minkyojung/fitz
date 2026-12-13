import { AbsoluteFill } from "remotion"

import { useFontsIn } from "../fonts"
import { Stage } from "../stage"
import { COUNTED, COUNTS, Corrected, Drafted, Layer, Reasoned, RECORDS } from "./layers"

/** 7, one way · Every edit is a lesson. — The three layers of one paragraph's sentence, stacked and turned as sheets
 *  laid on one another: Claude's draft, the translator's correction, the reason kept as a memo. Beside them, what such
 *  layers make, paragraph by paragraph — and how many the book being translated has made so far. */
export function Scene7a() {
  useFontsIn()
  return (
    <Stage>
      <AbsoluteFill>
        <div className="absolute top-[110px] left-[90px] w-[900px] [transform:perspective(2600px)_rotateY(18deg)_rotateX(8deg)] [transform-origin:0_50%]">
          <Layer what="Draft" who="Claude" className="w-[860px]">
            <Drafted />
          </Layer>
          <Layer what="Correction" who="the translator" className="relative mt-6 ml-10 w-[860px]">
            <Corrected />
          </Layer>
          <Layer what="Reason" who="a memo" className="relative mt-6 ml-20 w-[860px]">
            <Reasoned zoom={1.45} />
          </Layer>
        </div>
        <div className="absolute top-[90px] right-[90px] flex w-[760px] flex-col gap-4">
          <span className="text-[22px] font-semibold tracking-[-0.01em]">Kept, paragraph by paragraph</span>
          <div className="flex flex-col">
            {RECORDS.map((r, i) => (
              <div key={r.at} className={i === 0 ? "-mx-4 grid grid-cols-[3.5rem_1fr] gap-x-4 rounded-xl bg-muted px-4 py-3" : "grid grid-cols-[3.5rem_1fr] gap-x-4 border-b px-0 py-3"}>
                <span className="text-[19px] text-muted-foreground tabular-nums">{r.at}</span>
                <div className="flex min-w-0 flex-col gap-0.5">
                  <span lang="ko" className="truncate text-[21px]">
                    {r.was !== "—" && <span className="text-muted-foreground line-through decoration-foreground/40">{r.was}</span>}
                    {r.was !== "—" && " → "}
                    {r.now}
                  </span>
                  <span className="text-[17px] text-muted-foreground">
                    {r.by}
                    {r.why !== "—" && ` · ${r.why}`}
                  </span>
                </div>
              </div>
            ))}
          </div>
        </div>
        <div className="absolute right-[90px] bottom-[70px] flex w-[760px] flex-col gap-5">
          <div className="grid grid-cols-2 gap-x-10 gap-y-5">
            {COUNTS.map((c) => (
              <div key={c.what} className="flex flex-col">
                <span className="text-[84px] leading-none font-semibold tracking-[-0.045em] tabular-nums">{c.n}</span>
                <span className="text-[22px] text-muted-foreground">{c.what}</span>
              </div>
            ))}
          </div>
          <span className="text-[17px] text-muted-foreground">{COUNTED}</span>
        </div>
      </AbsoluteFill>
    </Stage>
  )
}
