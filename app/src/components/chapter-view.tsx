import { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import { notesOf } from "@shared/note-marks.ts"
import type { Chapter, GlossaryTerm, Segment } from "@shared/protocol.ts"

import { LoadError } from "@/components/load-error"
import { NoteActions } from "@/components/note-actions"
import { SegmentRow } from "@/components/segment-row"
import { SelectionBar } from "@/components/selection-bar"
import { TermPopover } from "@/components/term-form"
import { TermTip, type TermHandles } from "@/components/term-mark"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { request } from "@/data/api"
import { useLoad } from "@/hooks/use-load"
import { useSegmentEdits } from "@/hooks/use-segment-edits"

/** A chapter's paragraphs: the source on the left, its translation on the right, which a click opens for editing. */
export function ChapterView({ chapter, glossary, changes, goTo, onChanged }: {
  chapter: Chapter
  /** The book's terms, marked in the source. */
  glossary: GlossaryTerm[]
  /** Counts the book's changes: a new number loads the paragraphs again. */
  changes: number
  /** The paragraph to bring into view, once it is there. */
  goTo: { segmentId: number } | null
  /** Called once this view has changed what the server holds. */
  onChanged: () => void
}) {
  // the paragraphs and their notes, asked for together: one change, and both are as the book is
  const loaded = useLoad(chapter.id, async (signal) => {
    const [segments, notes] = await Promise.all([request("listSegments", { chapterId: chapter.id }, signal), request("listNotes", { chapterId: chapter.id }, signal)])
    return { segments, notes }
  }, changes)
  const segments: Segment[] = loaded.status === "ready" ? loaded.data.segments : []
  const edits = useSegmentEdits({ side: "target", segments, setSegments: (s) => loaded.status === "ready" && loaded.set({ ...loaded.data, segments: s }), onChanged })
  // where each note is in the translation as it is shown (a save on its way included), numbered across the chapter
  const notes = notesOf(segments.map((segment) => ({ id: segment.id, target: edits.sideOf(segment).shown })), loaded.status === "ready" ? loaded.data.notes : [])

  const rows = useRef<HTMLDivElement>(null)
  // one popover and one tooltip for all the terms
  const [terms] = useState<TermHandles>(() => ({ form: PopoverPrimitive.createHandle(), tip: TooltipPrimitive.createHandle() }))

  const there = goTo !== null && segments.some((s) => s.id === goTo.segmentId)
  useEffect(() => {
    if (there) document.querySelector(`[data-segment-id="${goTo.segmentId}"]`)?.scrollIntoView({ block: "center" })
  }, [goTo, there])

  if (loaded.status === "loading")
    return (
      <div className="flex flex-col gap-6 p-4 pt-0" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="grid grid-cols-2 gap-8">
            <Skeleton className="h-20" />
            <Skeleton className="h-20" />
          </div>
        ))}
      </div>
    )
  if (loaded.status === "error")
    return (
      <div className="p-4 pt-0">
        <LoadError what={`${chapter.title} could not be loaded`} error={loaded.error} retry={loaded.retry} />
      </div>
    )

  return (
    <div ref={rows} className="flex flex-1 flex-col px-4 pb-8">
      {segments.map((segment) => (
        <SegmentRow key={segment.id} segment={segment} target={edits.sideOf(segment)} notes={notes.get(segment.id)!} glossary={glossary} terms={terms} onSourceSeen={onChanged} onNotesChanged={onChanged} />
      ))}
      <SelectionBar
        root={rows}
        offer={(chosen, bar) => {
          if (chosen.side === "source") return <AddToGlossary words={chosen.words} glossary={glossary} done={bar.done} onChanged={onChanged} />
          // in a translation: notes, at words within one block, counted in the version they were chosen in
          if (!chosen.at || chosen.version === null) return null
          const pending = (notes.get(chosen.segmentId)?.notes ?? []).filter((n) => n.note.kind === "author" && n.at === null)
          return <NoteActions segmentId={chosen.segmentId} at={{ ...chosen.at, expectVersion: chosen.version }} pending={pending} bar={bar} onChanged={onChanged} />
        }}
      />
      <TermPopover handle={terms.form} terms={glossary} onChanged={onChanged} />
      <TermTip handle={terms.tip} />
    </div>
  )
}

/** Words chosen in a source, as a term: without the marks around them (a comma, a quotation mark). Not a sentence. */
const asTerm = (words: string) => {
  const term = words.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")
  return term && term.length <= 80 && !/\n/.test(term) ? term : null
}

/** Put the chosen words in the glossary, its form not yet decided; or say they are there already. */
function AddToGlossary({ words, glossary, done, onChanged }: { words: string; glossary: GlossaryTerm[]; done: () => void; onChanged: () => void }) {
  const term = asTerm(words)
  if (!term) return null
  if (glossary.some((t) => t.term.toLowerCase() === term.toLowerCase()))
    return <Button variant="ghost" size="xs" className="rounded-full" disabled>In glossary</Button>
  const add = async () => {
    try {
      await request("setGlossaryTerm", { term, translation: "", aliases: "", kind: "other", was: null })
      done()
      onChanged()
    } catch (e) {
      toast.error(`“${term}” was not added to the glossary`, { description: e instanceof Error ? e.message : String(e) })
    }
  }
  return <Button variant="ghost" size="xs" className="rounded-full" onClick={() => void add()}>Add to glossary</Button>
}
