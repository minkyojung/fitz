import { Composition, Still as StillComposition } from "remotion"

import { ContactSheet, sheetSize, type Still } from "./contact-sheet"
import { Scene0 } from "./scenes/scene-0"
import { Scene1 } from "./scenes/scene-1"
import { Scene2 } from "./scenes/scene-2"
import { Scene3 } from "./scenes/scene-3"
import { Scene4 } from "./scenes/scene-4"
import { Scene5 } from "./scenes/scene-5"
import { Scene5b } from "./scenes/scene-5b"
import { Scene6a } from "./scenes/scene-6a"
import { Scene6b } from "./scenes/scene-6b"
import { Scene7a } from "./scenes/scene-7a"
import { Scene7b } from "./scenes/scene-7b"
import { Scene8 } from "./scenes/scene-8"
import { FPS, framesOf, HEIGHT, WIDTH } from "./timing"

/** Every scene's still, in the order of the film; a scene with more than one has a letter for each (6 and 7: two ways
 *  of drawing them, to choose from; 5: its two moments). */
const STILLS: Still[] = [
  { id: "Scene0", scene: 0, component: Scene0 },
  { id: "Scene1", scene: 1, component: Scene1 },
  { id: "Scene2", scene: 2, component: Scene2 },
  { id: "Scene3", scene: 3, component: Scene3 },
  { id: "Scene4", scene: 4, component: Scene4 },
  { id: "Scene5", scene: 5, component: Scene5 },
  { id: "Scene5b", scene: 5, variant: "b", component: Scene5b },
  { id: "Scene6a", scene: 6, variant: "a", component: Scene6a },
  { id: "Scene6b", scene: 6, variant: "b", component: Scene6b },
  { id: "Scene7a", scene: 7, variant: "a", component: Scene7a },
  { id: "Scene7b", scene: 7, variant: "b", component: Scene7b },
  { id: "Scene8", scene: 8, component: Scene8 },
]

const Contact = () => <ContactSheet stills={STILLS} />

export function Root() {
  return (
    <>
      {/* each scene as long as the scene table has it: what is a still now is the first frame of its motion later */}
      {STILLS.map(({ id, scene, component }) => (
        <Composition key={id} id={id} component={component} width={WIDTH} height={HEIGHT} fps={FPS} durationInFrames={framesOf(scene)} />
      ))}
      <StillComposition id="Contact" component={Contact} {...sheetSize(STILLS)} />
    </>
  )
}
