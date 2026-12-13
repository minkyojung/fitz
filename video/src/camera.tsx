import type { ReactNode, Ref } from "react"

import { HEIGHT, WIDTH } from "./timing"

/** Where the camera is: the point of the world it films that is at the frame's middle (in the world's own pixels), how
 *  close it is (`scale`: 1 is the world at its own size), and how it is turned — about the frame's middle, tilted back
 *  or forward (`rotateX`), turned to a side (`rotateY`), and rolled (`rotate`), in degrees. A still is the camera at one
 *  place; a move is these, interpolated. */
export interface Shot {
  x: number
  y: number
  scale?: number
  rotateX?: number
  rotateY?: number
  rotate?: number
}

/** The frame, filming its children (the world: what is drawn at its own size, from its top left) from where `shot`
 *  says. `world` is the element turned and zoomed, for what is measured in it (measure.ts). */
export function Camera({ shot, world, children }: { shot: Shot; world?: Ref<HTMLDivElement>; children: ReactNode }) {
  const { x, y, scale = 1, rotateX = 0, rotateY = 0, rotate = 0 } = shot
  return (
    // far enough off that a turn is felt, not a fish-eye
    <div className="absolute inset-0 overflow-clip" style={{ perspective: 3200 }}>
      <div
        ref={world}
        className="absolute top-0 left-0 origin-top-left"
        style={{ transform: `translate(${WIDTH / 2}px, ${HEIGHT / 2}px) rotateX(${rotateX}deg) rotateY(${rotateY}deg) rotate(${rotate}deg) scale(${scale}) translate(${-x}px, ${-y}px)` }}
      >
        {children}
      </div>
    </div>
  )
}
