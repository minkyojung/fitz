import { useRef } from "react"

import { AppWindow } from "../app-window"
import { BookRows } from "../book-rows"
import { Camera } from "../camera"
import { Cursor } from "../cursor"
import { laidOut } from "../demo-book"
import { useFontsIn } from "../fonts"
import { useMeasured } from "../measure"
import { Stage } from "../stage"
import { WINDOW } from "../window-size"

const laid = laidOut(1)

/** 1 · A book, side by side. — Wide, on the whole window, turned a little as a desk is seen from a chair: the first
 *  chapter just opened from the sidebar (the pointer still on it), the source and its translation side by side, the
 *  last translated paragraph and, under it, the first not yet translated (¶12, typed in the next scene). */
export function Scene1() {
  const ready = useFontsIn()
  const world = useRef<HTMLDivElement>(null)
  const chapter = useMeasured(world, ready, ({ find, box }) => box(find('[data-chapter-id="1"]')))
  return (
    <Stage>
      <Camera world={world} shot={{ x: WINDOW.width / 2 + 10, y: WINDOW.height / 2 + 6, scale: 0.9, rotateX: 6, rotateY: -8 }}>
        <AppWindow width={WINDOW.width} height={WINDOW.height}>
          <BookRows laid={laid} from={10} to={13} top={420} />
        </AppWindow>
        {chapter && <Cursor x={chapter.x + 128} y={chapter.y + chapter.height / 2 + 3} />}
      </Camera>
    </Stage>
  )
}
