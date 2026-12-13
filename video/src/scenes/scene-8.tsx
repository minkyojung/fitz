import { AbsoluteFill } from "remotion"

import { Caption } from "../caption"
import { useFontsIn } from "../fonts"
import { Stage } from "../stage"

/** 8 · fitz — Translate the whole book. The name and the line, still. (The site's address goes under them once it is
 *  decided: docs/demo.md §6.) */
export function Scene8() {
  useFontsIn()
  return (
    <Stage>
      <AbsoluteFill className="items-center justify-center">
        <Caption name quiet="Translate the whole book.">
          fitz
        </Caption>
      </AbsoluteFill>
    </Stage>
  )
}
