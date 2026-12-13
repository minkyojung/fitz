import { useRef } from "react"

import { MemoAction } from "@/components/memo-form"
import { NoteActions } from "@/components/note-actions"

import { AppWindow } from "../app-window"
import { BookRows } from "../book-rows"
import { Camera } from "../camera"
import { Cursor } from "../cursor"
import { docOf, laidOut, typed } from "../demo-book"
import { useFontsIn } from "../fonts"
import { press, useMeasured, wordsIn } from "../measure"
import { Bar, stillBar } from "../selection-bar"
import { Stage } from "../stage"
import { WHOLE_WINDOW, WINDOW } from "../window-size"

/** ¶12 as the last scene left it: translated, a draft. */
const laid = laidOut(1, (s) => (s.id === typed.id ? docOf(typed.ko) : s.targetDoc))
/** The note the book has on "a spring pole.", and the words of the translation it goes on. */
const SOURCE_WORDS = "a spring pole."
const CHOSEN = "스프링 폴로"
const chosenAt = typed.ko.indexOf(CHOSEN)
const at = { start: chosenAt, end: chosenAt + CHOSEN.length, expectVersion: 1 }
const pending = laid.notes.get(typed.id)!.notes.filter((n) => n.note.kind === "author" && n.at === null)
/** Where the chapter is scrolled to: ¶12 this far down the window, the end of ¶11 over it. */
const ROW_AT = 300

/** 4 · Every note, where the author put it. — Tight on ¶12: in the source, the words the author's note 2 is on, shaded
 *  in the notes' blue with its number; in the translation, the same words chosen, the bar over them, the pointer
 *  pressing Place note 2. (Its number waits, faint, at the translation's end until then.) */
export function Scene4() {
  const ready = useFontsIn()
  const world = useRef<HTMLDivElement>(null)
  const row = `[data-segment-id="${typed.id}"]`
  const top = useMeasured(world, ready, ({ find, box }) => box(find(row)).y - ROW_AT)
  const words = useMeasured(world, top !== null, ({ find, box }) => {
    const chosen = wordsIn(find(`${row} [data-side="target"]`), CHOSEN)
    // chosen as the translator's drag would choose them
    const selection = window.getSelection()!
    selection.removeAllRanges()
    selection.addRange(chosen)
    return { chosen: box(chosen), source: box(wordsIn(find(`${row} [data-side="source"]`), SOURCE_WORDS)) }
  })
  const place = useMeasured(world, words !== null, ({ find, box }) => {
    const button = [...find("[data-selection-bar]").querySelectorAll("button")].find((b) => b.textContent?.includes("Place note"))!
    press(button, "translate-y-px bg-muted text-foreground")
    return { button: box(button), bar: box(find("[data-selection-bar]")) }
  })
  // from a little before the source's shaded words to the bar's end, the chosen words' line in the middle
  const span = words && place && { left: words.source.x - 150, right: place.bar.x + place.bar.width + 30, y: (words.source.y + words.chosen.y) / 2 - 20 }
  return (
    <Stage>
      <Camera world={world} shot={span ? { x: (span.left + span.right) / 2, y: span.y, scale: Math.min(2.2, 1920 / (span.right - span.left)), rotateX: 3, rotateY: 3 } : WHOLE_WINDOW}>
        <AppWindow width={WINDOW.width} height={WINDOW.height}>
          <BookRows laid={laid} from={typed.id - 1} to={typed.id + 1} top={top ?? 0} />
        </AppWindow>
        {words && (
          <Bar at={{ x: words.chosen.x + words.chosen.width / 2, y: words.chosen.y }}>
            <NoteActions segmentId={typed.id} at={at} words={CHOSEN} pending={pending} bar={stillBar} onChanged={() => {}} />
            <MemoAction segmentId={typed.id} side="target" at={at} bar={stillBar} onChanged={() => {}} />
          </Bar>
        )}
        {place && <Cursor x={place.button.x + place.button.width * 0.45} y={place.button.y + place.button.height * 0.6} />}
      </Camera>
    </Stage>
  )
}
