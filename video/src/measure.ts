import { useEffect, useRef, useState, type RefObject } from "react"
import { continueRender, delayRender } from "remotion"

/** Where something is in what the camera films, in that world's own pixels. */
export interface Box {
  x: number
  y: number
  width: number
  height: number
}

/** Some words of the text in `within`, the first time they are there: a range over its text nodes, whatever marks and
 *  shades cut them (a mark drawn between characters has no text). Not there, it says so: a still is never taken with
 *  something put in the wrong place. */
export function wordsIn(within: Element, words: string): Range {
  const nodes: Text[] = []
  const walker = document.createTreeWalker(within, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) nodes.push(walker.currentNode as Text)
  const text = nodes.map((node) => node.data).join("")
  const start = text.indexOf(words)
  if (start < 0) throw new Error(`“${words}” is not in what is drawn`)
  const range = document.createRange()
  let at = 0
  for (const node of nodes) {
    const end = at + node.data.length
    if (start >= at && start < end) range.setStart(node, start - at)
    if (start + words.length > at && start + words.length <= end) {
      range.setEnd(node, start + words.length - at)
      break
    }
    at = end
  }
  return range
}

type Look = { find: (selector: string) => Element; box: (target: Element | Range) => Box }

/** One look at `world` (the element the Camera turns and zooms) with its zoom and turn taken off, put back before
 *  anything is painted: where things are in the world's own pixels. */
function lookAt<T>(world: HTMLElement, measure: (look: Look) => T): T {
  const was = world.style.transform
  world.style.transform = "none"
  try {
    const origin = world.getBoundingClientRect()
    // drawn smaller as a whole (the contact sheet's thumbnails), its pixels are still the world's own
    const scale = origin.width / world.offsetWidth || 1
    return measure({
      find: (selector) => {
        const found = world.querySelector(selector)
        if (!found) throw new Error(`nothing drawn is ${selector}`)
        return found
      },
      box: (target) => {
        const r = target.getBoundingClientRect()
        return { x: (r.left - origin.left) / scale, y: (r.top - origin.top) / scale, width: r.width / scale, height: r.height / scale }
      },
    })
  } finally {
    world.style.transform = was
  }
}

/** What is measured is taken to have settled once it is the same this many frames running (a conversation's scroller
 *  goes to its end a while after it is drawn); it is looked at for at most MAX_LOOKS frames. */
const SETTLED_FRAMES = 20
const MAX_LOOKS = 240

/** What a scene measures of what is drawn in `world`, once `when` is true (once the fonts are in, or once what an
 *  earlier measure placed is drawn): `measure` finds what is drawn and says where it is, in the world's own pixels. It
 *  may also act on what it finds, as a hand would (choose words, press a button): what it does must come to the same
 *  when done again, as it is looked at again until it has settled. The frame is held until then; null before. */
export function useMeasured<T>(world: RefObject<HTMLDivElement | null>, when: boolean, measure: (look: Look) => T): T | null {
  const [handle] = useState(() => delayRender("What the scene measures of what it draws"))
  const [measured, setMeasured] = useState<T | null>(null)
  const latest = useRef(measure)
  useEffect(() => {
    latest.current = measure
  })
  useEffect(() => {
    const root = world.current
    if (!when || !root) return
    let frame = 0
    let last = ""
    let same = 0
    let looks = 0
    const look = () => {
      const seen = lookAt(root, latest.current)
      const said = JSON.stringify(seen)
      same = said === last ? same + 1 : 0
      last = said
      if (same >= SETTLED_FRAMES || ++looks >= MAX_LOOKS) setMeasured(seen)
      else frame = requestAnimationFrame(look)
    }
    frame = requestAnimationFrame(look)
    return () => cancelAnimationFrame(frame)
  }, [world, when])
  useEffect(() => {
    if (measured === null) return
    // let go once what was placed from it is painted too
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => continueRender(handle))
    })
    return () => cancelAnimationFrame(frame)
  }, [measured, handle])
  return measured
}

/** Draws `element` pressed, as the pointer on it would: `classes` are what its own variant has it be when pointed at
 *  and pressed (behind hover: and active:), written out, as nothing points at it or presses it. */
export function press(element: Element, classes: string) {
  element.classList.add(...classes.split(" "))
}
