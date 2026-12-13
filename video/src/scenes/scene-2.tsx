import { useRef } from "react"

import { AppWindow } from "../app-window"
import { BookRows, TypingRow } from "../book-rows"
import { Camera } from "../camera"
import { laidOut, typed } from "../demo-book"
import { useFontsIn } from "../fonts"
import { useMeasured } from "../measure"
import { Stage } from "../stage"
import { WHOLE_WINDOW, WINDOW } from "../window-size"

const laid = laidOut(1)
/** Typed so far: the paragraph's first two sentences, and the third up to the glossary's form of Titusville — its last
 *  syllable still being composed. */
const upTo = typed.ko.indexOf("타이터스빌") + "타이터스빌".length
const row = `[data-segment-id="${typed.id}"]`
/** Where the chapter is scrolled to: ¶12 this far down the window, the end of ¶11 over it. */
const ROW_AT = 260

/** 2 · Translate in place. Nothing moves. — Close, looking down on the page as on a desk, on ¶12 as its translation is typed into the place it
 *  is read in: the caret in the middle of the third sentence, the glossary's 타이터스빌 going in under the source's
 *  dotted Titusville, its last syllable still being composed. The pointer is away, as macOS hides it while keys are
 *  typed. */
export function Scene2() {
  const ready = useFontsIn()
  const world = useRef<HTMLDivElement>(null)
  const top = useMeasured(world, ready, ({ find, box }) => box(find(row)).y - ROW_AT)
  const seen = useMeasured(world, top !== null, ({ find, box }) => box(find(row)))
  return (
    <Stage>
      <Camera world={world} shot={seen ? { x: seen.x + seen.width / 2, y: seen.y + 120, scale: 1.5, rotateX: 7 } : WHOLE_WINDOW}>
        <AppWindow width={WINDOW.width} height={WINDOW.height}>
          <BookRows laid={laid} from={typed.id - 1} to={typed.id + 1} top={top ?? 0} instead={{ [typed.id]: <TypingRow key={typed.id} id={typed.id} typed={typed.ko.slice(0, upTo)} composing={1} laid={laid} /> }} />
        </AppWindow>
      </Camera>
    </Stage>
  )
}
