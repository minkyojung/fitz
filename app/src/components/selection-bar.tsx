import { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import { useEffect, useReducer, type ReactNode, type RefObject } from "react"

/** Words chosen in one side of one paragraph's read view. */
export interface Chosen {
  segmentId: number
  side: "source" | "target"
  /** The words as chosen, without the blanks around them. */
  words: string
  /** Where they are; the bar follows it as the page scrolls. */
  range: Range
  /** Where they are in the side's plain text (its blocks joined by a line break, as shared/doc.ts says), measured as they
   *  were chosen. */
  at: { start: number; end: number }
  /** The paragraph's version the words were chosen in: what `at` counts in. null if the row does not say. */
  version: number | null
}

/** The blocks of a side as it is read (its <p>s), not what is said beside them (what changed in a source). */
const blocksOf = (side: Element) => [...side.querySelectorAll("p:not([data-diff])")]

/** The block a boundary of a range is in, if it is in one: its node, or — a boundary between nodes — the node after it. */
function blockAt(node: Node, offset: number): HTMLElement | null {
  const at = node.nodeType === Node.ELEMENT_NODE && offset < node.childNodes.length ? node.childNodes[offset]! : node
  return (at instanceof Element ? at : at.parentElement)?.closest<HTMLElement>("[data-side] p:not([data-diff])") ?? null
}

/** The part of `range` inside `node`. */
function clipTo(range: Range, node: Node): Range {
  const part = document.createRange()
  part.selectNodeContents(node)
  if (range.compareBoundaryPoints(Range.START_TO_START, part) > 0) part.setStart(range.startContainer, range.startOffset)
  if (range.compareBoundaryPoints(Range.END_TO_END, part) < 0) part.setEnd(range.endContainer, range.endOffset)
  return part
}

/** The characters that are not blanks. */
const solid = (text: string) => text.replace(/\s+/g, "").length

/** What is chosen inside `root`, by the characters chosen: if all of them lie in one block of one side of one paragraph
 *  as it is read — not in an editor, which has its own words and keys. Where the choice begins or ends does not decide
 *  it: let go a little past a block's last word (under the paragraph, or at the next block's very start), the words
 *  chosen are that block's all the same. */
function chosenIn(root: HTMLElement): Chosen | null {
  const selection = window.getSelection()
  if (!selection || selection.isCollapsed || !selection.rangeCount) return null
  const range = selection.getRangeAt(0)
  const all = solid(range.toString())
  if (!all) return null
  // the chosen characters are in the block one end of the choice is in, or in none
  const ends = [blockAt(range.startContainer, range.startOffset), blockAt(range.endContainer, range.endOffset)]
  const block = ends.find((p) => p && range.intersectsNode(p) && solid(clipTo(range, p).toString()) > 0)
  const side = block?.closest<HTMLElement>("[data-side]")
  if (!block || !side || !root.contains(side) || side.querySelector("[contenteditable=true]")) return null
  const part = clipTo(range, block)
  const text = part.toString()
  // characters chosen outside the block: across blocks, or paragraphs, or sides
  if (solid(text) !== all) return null
  const row = side.closest<HTMLElement>("[data-segment-id]")
  if (!row) return null
  // where they are in the side's plain text (its blocks joined by a line break, as shared/doc.ts says), without the
  // blanks around them
  const blocks = blocksOf(side)
  const lead = document.createRange()
  lead.setStart(block, 0)
  lead.setEnd(part.startContainer, part.startOffset)
  const before = blocks.slice(0, blocks.indexOf(block)).reduce((n, p) => n + (p.textContent?.length ?? 0) + 1, 0) + lead.toString().length
  const words = text.trim()
  const start = before + (text.length - text.trimStart().length)
  const version = Number(row.dataset.version)
  return {
    segmentId: Number(row.dataset.segmentId),
    side: side.dataset.side === "source" ? "source" : "target",
    words,
    range: part,
    at: { start, end: start + words.length },
    version: Number.isInteger(version) ? version : null,
  }
}

/** The same words, at the same place. */
const same = (a: Chosen | null, b: Chosen | null) =>
  a === b || (!!a && !!b && a.segmentId === b.segmentId && a.side === b.side && a.words === b.words && a.at.start === b.at.start && a.at.end === b.at.end && a.version === b.version)

/** What an action in the bar can do to it: `done` once it has done its part (the bar goes, and the words are let go);
 *  `hold` while something is written in it — the words may stop being chosen as the focus moves in, and the bar stays. */
export interface BarControl {
  done: () => void
  hold: () => void
}

/** The bar's words, and whether it is held: something is written in it — the focus is in it, and the words may stop
 *  being chosen meanwhile — and the choice is not looked at until it is closed. */
interface BarState {
  chosen: Chosen | null
  held: boolean
}
type BarAction = { type: "chose"; now: Chosen | null } | { type: "hold" } | { type: "close" }
function barState(state: BarState, action: BarAction): BarState {
  if (action.type === "hold") return { ...state, held: true }
  if (action.type === "close") return { chosen: null, held: false }
  return state.held || same(state.chosen, action.now) ? state : { chosen: action.now, held: false }
}

/** One bar for all the paragraphs in `root`, over the words chosen in one of them: with what `offer` gives for them —
 *  nothing, and there is no bar. It follows the choice as it is (the browser's `selectionchange`): made with the mouse
 *  once it is let go, grown with the keys at once, gone when it goes. Pressing it keeps the words chosen; it goes with
 *  the choice (unless held), with Escape, with a press outside it, and when an action is done. While it is held —
 *  something is written in it — the choice is not looked at, and the next one made is. `onChoose` hears of each choice
 *  made, and not of its going: the words were chosen there, wherever the keys go next. */
export function SelectionBar({ root, offer, onChoose }: {
  root: RefObject<HTMLElement | null>
  offer: (chosen: Chosen, bar: BarControl) => ReactNode
  onChoose?: (chosen: Chosen) => void
}) {
  const [{ chosen }, dispatch] = useReducer(barState, { chosen: null, held: false })
  useEffect(() => {
    // a choice being made with the mouse is looked at once it is let go; after the browser has settled it
    let pressed = false
    let waiting = 0
    const look = () => {
      cancelAnimationFrame(waiting)
      waiting = requestAnimationFrame(() => {
        if (!pressed) dispatch({ type: "chose", now: root.current ? chosenIn(root.current) : null })
      })
    }
    const press = () => {
      pressed = true
    }
    const letGo = () => {
      pressed = false
      look()
    }
    document.addEventListener("pointerdown", press)
    document.addEventListener("pointerup", letGo)
    document.addEventListener("pointercancel", letGo)
    document.addEventListener("selectionchange", look)
    return () => {
      cancelAnimationFrame(waiting)
      document.removeEventListener("pointerdown", press)
      document.removeEventListener("pointerup", letGo)
      document.removeEventListener("pointercancel", letGo)
      document.removeEventListener("selectionchange", look)
    }
  }, [root])

  useEffect(() => {
    if (chosen) onChoose?.(chosen)
  }, [chosen, onChoose])

  const close = () => dispatch({ type: "close" })
  const bar: BarControl = {
    done: () => {
      close()
      window.getSelection()?.removeAllRanges()
    },
    hold: () => dispatch({ type: "hold" }),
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
