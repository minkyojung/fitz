import { useEffect, type RefObject } from "react"

const KEYS = ["PageUp", "PageDown", "Home", "End", "ArrowUp", "ArrowDown", " "]
/** What scrolls on its own, or is typed into: its keys are its own. */
const KEEPS = "[data-claude], [data-base-ui-portal], [contenteditable=true], input, textarea, select"

/** The keys that scroll, for a part of the page that scrolls in place of the window. The browser gives them to what is
 *  focused: with nothing focused, or a button outside that part, they would scroll nothing. The part is focused as such
 *  a key is pressed — not before, so nothing else loses the focus — and the browser scrolls it. */
export function useScrollKeys(part: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || !KEYS.includes(event.key)) return
      const target = event.target instanceof Element ? event.target : null
      if (!part.current || !target || part.current.contains(target) || target.closest(KEEPS)) return
      // Space presses a button
      if (event.key === " " && target.closest("button, [role=checkbox], a[href]")) return
      part.current.focus({ preventScroll: true })
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [part])
}
