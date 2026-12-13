import type { Shot } from "./camera"

/** The app's window in every scene: a desk's window on a 16-inch Mac, roomy enough for the book side by side and
 *  Claude's panel beside it. (The app opens at 1280 × 800 the first time, and is kept at whatever size it is left.) */
export const WINDOW = { width: 1600, height: 1000 } as const

/** The camera on the whole window, straight on: where a scene's camera is until it has measured where to go. All of
 *  the window is in the frame then — what waits to be seen before it settles (a conversation's scroller, which goes to
 *  its end once it is in view) settles as it will be filmed. */
export const WHOLE_WINDOW: Shot = { x: WINDOW.width / 2, y: WINDOW.height / 2, scale: 1 }
