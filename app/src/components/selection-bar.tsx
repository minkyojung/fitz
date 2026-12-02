import { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import { useEffect, useState, type ReactNode, type RefObject } from "react"

/** Words chosen in one side of one paragraph's read view. */
export interface Chosen {
  segmentId: number
  side: "source" | "target"
  /** The words as chosen, without the blanks around them. */
  words: string
  /** Where they are; the bar follows it as the page scrolls. */
  range: Range
}

/** What is chosen inside `root`, if it all lies in one side of one paragraph as it is read — not in an editor, which has
 *  its own words and keys, and not across paragraphs. */
function chosenIn(root: HTMLElement): Chosen | null {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null
  const range = selection.getRangeAt(0)
  const around = range.commonAncestorContainer
  const side = (around instanceof Element ? around : around.parentElement)?.closest<HTMLElement>("[data-side]")
  if (!side || !root.contains(side) || side.querySelector("[contenteditable=true]")) return null
  const row = side.closest<HTMLElement>("[data-segment-id]")
  const words = range.toString().trim()
  if (!row || !words) return null
  return { segmentId: Number(row.dataset.segmentId), side: side.dataset.side === "source" ? "source" : "target", words, range: range.cloneRange() }
}

/** One bar for all the paragraphs in `root`, over the words chosen in one of them once the choosing is done (the mouse
 *  let go): with what `offer` gives for them — nothing, and there is no bar. Pressing it keeps the words chosen; it goes
 *  with the choice, with Escape, and with `done`, which an action calls once it has done its part. */
export function SelectionBar({ root, offer }: { root: RefObject<HTMLElement | null>; offer: (chosen: Chosen, done: () => void) => ReactNode }) {
  const [chosen, setChosen] = useState<Chosen | null>(null)
  useEffect(() => {
    // after the browser has settled the choice the press ended
    const look = () => requestAnimationFrame(() => setChosen(root.current ? chosenIn(root.current) : null))
    const gone = () => {
      if (window.getSelection()?.isCollapsed ?? true) setChosen(null)
    }
    document.addEventListener("pointerup", look)
    document.addEventListener("selectionchange", gone)
    return () => {
      document.removeEventListener("pointerup", look)
      document.removeEventListener("selectionchange", gone)
    }
  }, [root])

  const done = () => {
    window.getSelection()?.removeAllRanges()
    setChosen(null)
  }
  const offered = chosen ? offer(chosen, done) : null
  return (
    <PopoverPrimitive.Root open={offered != null} onOpenChange={(open) => !open && setChosen(null)} modal={false}>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner anchor={chosen && { getBoundingClientRect: () => chosen.range.getBoundingClientRect() }} side="top" sideOffset={6} className="isolate z-50">
          <PopoverPrimitive.Popup
            data-selection-bar
            initialFocus={false}
            finalFocus={false}
            // a press on the bar is not a press on the page: the words stay chosen
            onMouseDown={(event) => event.preventDefault()}
            // the app's popover, as a bar: its surface, ring and way in and out
            className="z-50 flex origin-(--transform-origin) items-center gap-1 rounded-full bg-popover p-1 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/5 outline-hidden duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=top]:slide-in-from-bottom-2 dark:ring-foreground/10 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
          >
            {offered}
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )
}
