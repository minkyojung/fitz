import type { ComponentType } from "react"
import { AbsoluteFill } from "remotion"

import { Stage } from "./stage"
import { HEIGHT, SCENES, WIDTH, type SceneNumber } from "./timing"

/** How many stills a row of the sheet holds, and how much smaller each is drawn. */
const COLUMNS = 3
const CELL = { width: WIDTH / COLUMNS, height: HEIGHT / COLUMNS }
const LABEL = 52
const GAP = 24

export interface Still {
  id: string
  scene: SceneNumber
  /** Which of the scene's stills this is, when it has more than one. */
  variant?: string
  component: ComponentType
}

/** The contact sheet's size for these stills. */
export const sheetSize = (stills: readonly Still[]) => ({ width: WIDTH + GAP * (COLUMNS + 1), height: Math.ceil(stills.length / COLUMNS) * (CELL.height + LABEL + GAP) + GAP })

/** Every still at a third of its size, in the order of the film, each with its scene's number and copy: the scenes
 *  themselves, drawn again here, not pictures of them. */
export function ContactSheet({ stills }: { stills: readonly Still[] }) {
  return (
    <Stage>
      <AbsoluteFill className="bg-muted">
        <div className="grid gap-6 p-6" style={{ gridTemplateColumns: `repeat(${COLUMNS}, ${CELL.width}px)` }}>
          {stills.map(({ id, scene, variant, component: Scene }) => (
            <figure key={id} className="flex flex-col">
              <div className="relative overflow-clip rounded-md ring-1 ring-foreground/10" style={CELL}>
                <div className="absolute top-0 left-0 origin-top-left" style={{ width: WIDTH, height: HEIGHT, transform: `scale(${1 / COLUMNS})` }}>
                  <Scene />
                </div>
              </div>
              <figcaption className="flex items-baseline gap-2 pt-3 text-[18px]" style={{ height: LABEL }}>
                <span className="font-semibold tabular-nums">
                  {scene}
                  {variant}
                </span>
                <span className="truncate text-muted-foreground">{SCENES[scene].copy}</span>
              </figcaption>
            </figure>
          ))}
        </div>
      </AbsoluteFill>
    </Stage>
  )
}
