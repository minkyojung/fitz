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
  /** Where they are in the side's plain text (its blocks joined by a line break, as shared/doc.ts says), measured as they
   *  were chosen; null when they cross from one block into another. */
  at: { start: number; end: number } | null
  /** The paragraph's version the words were chosen in: what `at` counts in. null if the row does not say. */
  version: number | null
}

/** Where `range` is in the plain text of `side`'s blocks (its <p>s, joined by a line break), if it is within one of them.
 *  Only text is counted: a mark drawn between characters has none. */
function offsetsIn(side: Element, range: Range): { start: number; end: number } | null {
  const blocks = [...side.querySelectorAll("p")]
  const blockOf = (node: Node) => blocks.findIndex((p) => p.contains(node))
  const block = blockOf(range.startContainer)
  if (block === -1 || blockOf(range.endContainer) !== block) return null
  const before = blocks.slice(0, block).reduce((n, p) => n + (p.textContent?.length ?? 0) + 1, 0)
  const lead = document.createRange()
  lead.setStart(blocks[block]!, 0)
  lead.setEnd(range.startContainer, range.startOffset)
  const start = before + lead.toString().length
  return { start, end: start + range.toString().length }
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
  const version = Number(row.dataset.version)
  return {
    segmentId: Number(row.dataset.segmentId),
    side: side.dataset.side === "source" ? "source" : "target",
    words,
    range: range.cloneRange(),
    at: offsetsIn(side, range),
    version: Number.isInteger(version) ? version : null,
  }
}

/** What an action in the bar can do to it: `done` once it has done its part (the bar goes, and the words are let go);
 *  `hold` while something is written in it — the words may stop being chosen as the focus moves in, and the bar stays. */
export interface BarControl {
  done: () => void
  hold: () => void
}

/** One bar for all the paragraphs in `root`, over the words chosen in one of them once the choosing is done (the mouse
 *  let go): with what `offer` gives for them — nothing, and there is no bar. Pressing it keeps the words chosen; it goes
 *  with the choice (unless held), with Escape, with a press outside it, and when an action is done. `onChoose` hears of
 *  each choice made, and not of its going: the words were chosen there, wherever the keys go next. */
export function SelectionBar({ root, offer, onChoose }: {
  root: RefObject<HTMLElement | null>
  offer: (chosen: Chosen, bar: BarControl) => ReactNode
  onChoose?: (chosen: Chosen) => void
}) {
  const [chosen, setChosen] = useState<Chosen | null>(null)
  /** Something is being written in the bar: the choice is not looked at again until it is done. */
  const [held, setHeld] = useState(false)
  useEffect(() => {
    if (held) return
    // after the browser has settled the choice the press ended — unless the bar is held meanwhile (a press on its button
    // that begins writing is such a press): what is waiting is let go with the rest
    let waiting = 0
    const look = () => {
      cancelAnimationFrame(waiting)
      waiting = requestAnimationFrame(() => setChosen(root.current ? chosenIn(root.current) : null))
    }
    const gone = () => {
      if (window.getSelection()?.isCollapsed ?? true) setChosen(null)
    }
    document.addEventListener("pointerup", look)
    document.addEventListener("selectionchange", gone)
    return () => {
      cancelAnimationFrame(waiting)
      document.removeEventListener("pointerup", look)
      document.removeEventListener("selectionchange", gone)
    }
  }, [root, held])

  useEffect(() => {
    if (chosen) onChoose?.(chosen)
  }, [chosen, onChoose])

  const close = () => {
    setHeld(false)
    setChosen(null)
  }
  const bar: BarControl = {
    done: () => {
      close()
      window.getSelection()?.removeAllRanges()
    },
    hold: () => setHeld(true),
  }
  const offered = chosen ? offer(chosen, bar) : null
  return (
    <PopoverPrimitive.Root open={offered != null} onOpenChange={(open) => !open && close()} modal={false}>
      <PopoverPrimitive.Portal>
        <PopoverPrimitive.Positioner anchor={chosen && { getBoundingClientRect: () => chosen.range.getBoundingClientRect() }} side="top" sideOffset={6} className="isolate z-50">
          <PopoverPrimitive.Popup
            data-selection-bar
            initialFocus={false}
            finalFocus={false}
            // a press on the bar is not a press on the page: the words stay chosen — but one in a box written in goes there
            onMouseDown={(event) => {
              if (!(event.target instanceof Element && event.target.closest("textarea, input"))) event.preventDefault()
            }}
            // the app's popover, as a bar: its surface, ring and way in and out — round as a pill while it holds buttons,
            // the popover's own corner once it holds something written in
            className="z-50 flex origin-(--transform-origin) items-center gap-1 rounded-full bg-popover has-[textarea]:rounded-3xl p-1 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/5 outline-hidden duration-100 data-[side=bottom]:slide-in-from-top-2 data-[side=top]:slide-in-from-bottom-2 dark:ring-foreground/10 data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95"
          >
            {offered}
          </PopoverPrimitive.Popup>
        </PopoverPrimitive.Positioner>
      </PopoverPrimitive.Portal>
    </PopoverPrimitive.Root>
  )
}
