import { useRef } from "react"

import { AppWindow } from "../app-window"
import { BookRows } from "../book-rows"
import { Camera } from "../camera"
import { Cursor } from "../cursor"
import { laidOut, memos } from "../demo-book"
import { useFontsIn } from "../fonts"
import { useMeasured, wordsIn } from "../measure"
import { Stage } from "../stage"
import { WHOLE_WINDOW, WINDOW } from "../window-size"

/** The memo scene 5 writes, now added: the book as demo/ has it. */
const WRITTEN = memos.find((m) => m.segmentId === 7 && m.side === "source")!
const laid = laidOut(1)
const at = `[data-segment-id="${WRITTEN.segmentId}"]`
/** Where the chapter is scrolled to: ¶7 this far down the window, the end of ¶6 over it. */
const ROW_AT = 320

/** 5, its other moment · Keep the reasons, not just the result. — The memo just added: the words it is on shaded in
 *  the memos' yellow in the source, and the memo under the paragraph — what it is about, whom it is for, and why the
 *  words were read as they were. The pointer rests where it added it, over the source's words. (Scene 5's own still is
 *  the moment before: the memo written in the bar.) */
export function Scene5b() {
  const ready = useFontsIn()
  const world = useRef<HTMLDivElement>(null)
  const top = useMeasured(world, ready, ({ find, box }) => box(find(at)).y - ROW_AT)
  const seen = useMeasured(world, top !== null, ({ find, box }) => ({
    words: box(wordsIn(find(`${at} [data-side="source"]`), WRITTEN.anchor!.exact)),
    source: box(find(`${at} [data-side="source"]`)),
    memo: box(find(`${at} [data-memos]`)),
  }))
  const span = seen && { left: seen.source.x - 20, right: seen.memo.x + seen.memo.width + 20, top: seen.words.y - 120, bottom: seen.memo.y + seen.memo.height + 20 }
  return (
    <Stage>
      <Camera world={world} shot={seen && span ? { x: (span.left + span.right) / 2, y: (span.top + span.bottom) / 2, scale: Math.min(1.6, 1880 / (span.right - span.left), 1040 / (span.bottom - span.top)), rotateY: -8, rotateX: 5 } : WHOLE_WINDOW}>
        <AppWindow width={WINDOW.width} height={WINDOW.height}>
          <BookRows laid={laid} from={WRITTEN.segmentId - 1} to={WRITTEN.segmentId + 1} top={top ?? 0} />
        </AppWindow>
        {/* where it pressed the arrow that added it (scene 5), over the words now: the I-beam */}
        {seen && <Cursor kind="text" x={seen.words.x + seen.words.width - 40} y={seen.words.y - 34} />}
      </Camera>
    </Stage>
  )
}
