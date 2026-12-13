import { AbsoluteFill } from "remotion"

import { Caption } from "../caption"
import { useFontsIn } from "../fonts"
import { Stage } from "../stage"

/** 0 · fitz — A translator's desk for a whole book. The name and the line on the bare ground, once both have stood up. */
export function Scene0() {
  useFontsIn()
  return (
    <Stage>
      <AbsoluteFill className="items-center justify-center">
        <Caption name quiet="A translator’s desk for a whole book.">
          fitz
        </Caption>
      </AbsoluteFill>
    </Stage>
  )
}
