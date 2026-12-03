import { useState } from "react"
import { toast } from "sonner"

import type { NoteInPlace } from "@shared/note-marks.ts"

import type { BarControl } from "@/components/selection-bar"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { ApiError, request } from "@/data/api"

/** What words chosen in a paragraph's translation offer, in the bar over them: a translator's note, written there and
 *  placed at them; and each author's note of the paragraph not placed yet, placed at them. `at` is where the words are,
 *  in the paragraph's version they were chosen in: the server makes the anchor, and refuses if the paragraph has changed
 *  since. */
export function NoteActions({ segmentId, at, pending, bar, onChanged }: {
  segmentId: number
  at: { start: number; end: number; expectVersion: number }
  /** The paragraph's author's notes not placed, or whose words are gone. */
  pending: NoteInPlace[]
  bar: BarControl
  onChanged: () => void
}) {
  const [writing, setWriting] = useState(false)
  const [body, setBody] = useState("")

  /** Done or not, the bar goes: refused, the words are to be chosen again — and what was written is said, not lost. */
  const after = async (what: string, act: () => Promise<unknown>) => {
    try {
      await act()
    } catch (e) {
      const written = body.trim() ? ` What you wrote: “${body.trim()}”` : ""
      if (e instanceof ApiError && e.status === 409) toast.warning("The paragraph changed since the words were chosen", { description: `Choose them again.${written}` })
      else toast.error(`The note was not ${what}`, { description: `${e instanceof Error ? e.message : String(e)}${written}` })
    }
    bar.done()
    onChanged()
  }
  const add = () => body.trim() && void after("added", () => request("addNote", { segmentId, at, body: body.trim() }))

  if (writing)
    return (
      <div className="flex w-72 flex-col gap-1.5 p-1">
        <Textarea
          autoFocus
          value={body}
          lang="ko"
          rows={2}
          aria-label="New translator's note"
          placeholder="Translator's note…"
          className="reading min-h-12 rounded-xl px-2 py-1.5 text-[13px]/relaxed md:text-[13px]/relaxed"
          onChange={(event) => setBody(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              add()
            }
          }}
        />
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="xs" onClick={bar.done}>Cancel</Button>
          <Button size="xs" disabled={!body.trim()} onClick={add}>Add note</Button>
        </div>
      </div>
    )
  return (
    <>
      <Button
        variant="ghost"
        size="xs"
        className="rounded-full"
        onClick={() => {
          // the focus goes into the bar, and the words stop being chosen: the bar stays for what is written
          bar.hold()
          setWriting(true)
        }}
      >
        Translator's note
      </Button>
      {pending.map(({ note, label }) => (
        <Button key={note.id} variant="ghost" size="xs" className="rounded-full" title={note.bodySource ?? undefined}
          onClick={() => void after("placed", () => request("placeNote", { id: note.id, at, was: note.targetAnchor?.exact ?? null }))}>
          Place note {label}
        </Button>
      ))}
    </>
  )
}
