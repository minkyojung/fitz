// The video's scenes as docs/demo.md §3 sets them out: each one's length, and the copy it shows. Every composition takes
// its length from here, so that the scenes, laid end to end, are the film the table describes.

export const FPS = 30
export const WIDTH = 1920
export const HEIGHT = 1080

export const SCENES = {
  0: { seconds: 3, copy: "fitz · A translator's desk for a whole book." },
  1: { seconds: 8, copy: "A book, side by side." },
  2: { seconds: 10, copy: "Translate in place. Nothing moves." },
  3: { seconds: 14, copy: "An AI that asks before it writes." },
  4: { seconds: 10, copy: "Every note, where the author put it." },
  5: { seconds: 10, copy: "Keep the reasons, not just the result." },
  6: { seconds: 8, copy: "The manuscript never leaves the desk." },
  7: { seconds: 10, copy: "Every edit is a lesson." },
  8: { seconds: 4, copy: "fitz · Translate the whole book." },
} as const

export type SceneNumber = keyof typeof SCENES

/** A scene's length in frames. */
export const framesOf = (scene: SceneNumber) => SCENES[scene].seconds * FPS
