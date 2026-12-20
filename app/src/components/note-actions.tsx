import { NoteAddIcon, PinIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useEffect, useState } from "react"
import { toast } from "sonner"

import type { NoteInPlace } from "@shared/note-marks.ts"

import type { BarControl } from "@/components/selection-bar"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { ApiError, request } from "@/data/api"
import { useDrafts } from "@/hooks/use-drafts"

/** What words chosen in a paragraph's translation offer, in the bar over them: a translator's note, written there and
 *  placed at them; and each author's note of the paragraph not placed yet, placed at them. `at` is where the words are,
 *  in the paragraph's version they were chosen in: the server makes the anchor, and refuses if the paragraph has changed
 *  since. A note written is kept as it is written (lib/drafts.ts): the bar gone before it is added — a reload, a press
 *  elsewhere, a refusal — it waits under the paragraph; Cancel and Escape let it go. One waiting there opens here. */
export function NoteActions({ segmentId, at, words, pending, bar, onChanged, onWriting }: {
  segmentId: number
  at: { start: number; end: number; expectVersion: number }
  /** The words chosen, as the translation shows them. */
  words: string
  /** The paragraph's author's notes not placed, or whose words are gone. */
  pending: NoteInPlace[]
  bar: BarControl
  onChanged: () => void
  /** Told as a note begins to be written in the bar: it has the bar to itself. */
  onWriting?: (writing: boolean) => void
}) {
  const drafts = useDrafts()
  const [writing, setWriting] = useState(false)
  const [body, setBody] = useState(() => drafts.newNote(segmentId)?.text ?? "")
  // while it is written here, it is not shown under the paragraph as well
  useEffect(() => {
    if (!writing) return
    drafts.setWriting(segmentId)
    return () => drafts.setWriting(null)
  }, [writing, drafts, segmentId])
  const write = (next: string) => {
    setBody(next)
    drafts.setNewNote(segmentId, next.trim() ? { at, words, text: next } : null)
  }
  const drop = () => {
    drafts.setNewNote(segmentId, null)
    bar.done()
  }

  /** Done or not, the bar goes: refused, the words are to be chosen again — and what was written waits, not lost. */
  const after = async (what: string, act: () => Promise<unknown>) => {
    try {
      await act()
    } catch (e) {
      const written = body.trim() ? " What you wrote is kept under the paragraph." : ""
      if (e instanceof ApiError && e.status === 409) toast.warning("The paragraph changed since the words were chosen", { description: `Choose them again.${written}` })
      else toast.error(`The note was not ${what}`, { description: `${e instanceof Error ? e.message : String(e)}${written}` })
    }
    bar.done()
    onChanged()
  }
  const add = () =>
    body.trim() &&
    void after("added", async () => {
      await request("addNote", { segmentId, at, body: body.trim() })
      drafts.setNewNote(segmentId, null)
    })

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
          onChange={(event) => write(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              add()
            } else if (event.key === "Escape") drafts.setNewNote(segmentId, null)
          }}
        />
        <div className="flex justify-end gap-1">
          <Button variant="ghost" size="xs" onClick={drop}>Cancel</Button>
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
          onWriting?.(true)
        }}
      >
        <HugeiconsIcon icon={NoteAddIcon} strokeWidth={2} data-icon="inline-start" />
        Translator's note
      </Button>
      {pending.map(({ note, label }) => (
        <Button key={note.id} variant="ghost" size="xs" className="rounded-full" title={note.bodySource ?? undefined}
          onClick={() => void after("placed", () => request("placeNote", { id: note.id, at, was: note.targetAnchor?.exact ?? null }))}>
          <HugeiconsIcon icon={PinIcon} strokeWidth={2} data-icon="inline-start" />
          Place note {label}
        </Button>
      ))}
    </>
  )
}
