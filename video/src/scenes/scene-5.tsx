import { useRef } from "react"

import { MemoForm } from "@/components/memo-form"

import { AppWindow } from "../app-window"
import { BookRows } from "../book-rows"
import { Camera } from "../camera"
import { Cursor } from "../cursor"
import { laidOut, memos } from "../demo-book"
import { useFontsIn } from "../fonts"
import { press, useMeasured, wordsIn } from "../measure"
import { Bar } from "../selection-bar"
import { Stage } from "../stage"
import { WHOLE_WINDOW, WINDOW } from "../window-size"

/** The memo written in this scene: the book's on ¶7's source — what "as good, or better, than coal" is compared as —
 *  not yet there, being written; and the one before it, on ¶6's translation, decided, under its paragraph. */
const WRITTEN = memos.find((m) => m.segmentId === 7 && m.side === "source")!
const laid = laidOut(1, undefined, { memos: memos.filter((m) => m !== WRITTEN) })
const before = `[data-segment-id="${WRITTEN.segmentId - 1}"]`
const at = `[data-segment-id="${WRITTEN.segmentId}"]`

/** Where the chapter is scrolled to: the memo under ¶6 this far down the middle. */
const MEMO_AT = 330

/** 5 · Keep the reasons, not just the result. — Turned the other way, over the page: under ¶6, a memo already decided;
 *  in ¶7, words chosen in the source and the memo for them written in the bar over them — Meaning, External: for the
 *  editor — the pointer on the arrow that adds it. (Scene 5b is the moment after: the words shaded in the memos'
 *  yellow, the memo under the paragraph.) */
export function Scene5() {
  const ready = useFontsIn()
  const world = useRef<HTMLDivElement>(null)
  // where the chapter is scrolled to, from where the memo under ¶6 is with it at its top
  const top = useMeasured(world, ready, ({ find, box }) => box(find(`${before} [data-memos]`)).y - MEMO_AT)
  const seen = useMeasured(world, top !== null, ({ find, box }) => ({
    words: box(wordsIn(find(`${at} [data-side="source"]`), WRITTEN.anchor!.exact)),
    source: box(find(`${at} [data-side="source"]`)),
    memo: box(find(`${before} [data-memos]`)),
  }))
  // from the source's left edge to the memo's right, as close as the frame holds them
  const span = seen && { left: seen.source.x - 20, right: seen.memo.x + seen.memo.width + 20 }
  // the memo typed into the bar's own field (its words are its own state: given as the keys would give them)
  useMeasured(world, seen !== null, ({ find }) => {
    const field = find("[data-memo-form] textarea") as HTMLTextAreaElement
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, WRITTEN.body)
    field.dispatchEvent(new Event("input", { bubbles: true }))
    press(find('[data-memo-form] [aria-label="Add memo"]'), "translate-y-px bg-primary/80")
    return true
  })
  return (
    <Stage>
      <Camera world={world} shot={seen && span ? { x: (span.left + span.right) / 2, y: (seen.memo.y + seen.words.y) / 2 + 10, scale: Math.min(1.6, 1900 / (span.right - span.left)), rotateY: 7, rotateX: 4 } : WHOLE_WINDOW}>
        <AppWindow width={WINDOW.width} height={WINDOW.height}>
          <BookRows laid={laid} from={WRITTEN.segmentId - 1} to={WRITTEN.segmentId} top={top ?? 0} />
        </AppWindow>
        {seen && (
          <Bar at={{ x: seen.words.x + seen.words.width / 2, y: seen.words.y }}>
            <MemoForm onAdd={() => {}} onCancel={() => {}} />
            {/* on the arrow that adds it, at the form's lower right: wherever the words written leave it */}
            <div className="absolute right-[17px] bottom-[12px]">
              <Cursor x={0} y={0} />
            </div>
          </Bar>
        )}
      </Camera>
    </Stage>
  )
}
