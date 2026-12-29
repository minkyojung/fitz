import { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import { BookOpen01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip"
import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import { PLACE_WORDS, type Place } from "@shared/live-protocol.ts"
import { memosOf } from "@shared/memo-marks.ts"
import { notesOf, type NoteInPlace } from "@shared/note-marks.ts"
import type { Chapter, GlossaryTerm, Memo, Note, Segment } from "@shared/protocol.ts"

import { LoadError } from "@/components/load-error"
import { MemoAction } from "@/components/memo-form"
import { MemoPopover } from "@/components/memo-list"
import { MemoTip, type MemoHandles } from "@/components/memo-mark"
import { NoteActions } from "@/components/note-actions"
import { SegmentRow } from "@/components/segment-row"
import { SelectionBar, type BarControl, type Chosen } from "@/components/selection-bar"
import { TermPopover } from "@/components/term-form"
import { TermTip, type TermHandles } from "@/components/term-mark"
import { Button } from "@/components/ui/button"
import { Skeleton } from "@/components/ui/skeleton"
import { request } from "@/data/api"
import { useLoad } from "@/hooks/use-load"
import { useSegmentEdits } from "@/hooks/use-segment-edits"
import type { Cache } from "@/lib/chapter-cache"

/** Where the translator is in a chapter, as this view knows it: the paragraphs on screen are measured when asked. */
export type ChapterPlace = Omit<Place, "onScreen">

/** A chapter's paragraphs: the source on the left, its translation on the right, which a click opens for editing. */
/** What a chapter's view shows: its paragraphs and their notes, asked for together — one change, and both are as the
 *  book is. */
export type ChapterData = { segments: Segment[]; notes: Note[]; memos: Memo[] }
export const loadChapter = async (chapterId: number): Promise<ChapterData> => {
  const [segments, notes, memos] = await Promise.all([request("listSegments", { chapterId }), request("listNotes", { chapterId }), request("listMemos", { chapterId })])
  return { segments, notes, memos }
}

export function ChapterView({ chapter, data, glossary, changes, goTo, openAt, onChanged, onPlace }: {
  chapter: Chapter
  /** What chapters show, kept (lib/chapter-cache.ts): this one begins with it when it was asked for before it was gone
   *  to, and asks through it otherwise. */
  data: Cache<ChapterData>
  /** The book's terms, marked in the source. */
  glossary: GlossaryTerm[]
  /** Counts the book's changes: a new number loads the paragraphs again. */
  changes: number
  /** The paragraph to bring into view, once it is there. */
  goTo: { segmentId: number } | null
  /** The paragraph to open at, at the top: the one the translator was at in this chapter. */
  openAt: number | null
  /** Called once this view has changed what the server holds. */
  onChanged: () => void
  /** Told where the translator is: in the chapter, once it is shown; at a paragraph, when they begin editing it or
   *  choose words in it — which stays so as the keys go elsewhere; and nowhere, once the chapter is gone. */
  onPlace?: (place: ChapterPlace | null) => void
}) {
  const loaded = useLoad(chapter.id, () => data.get(chapter.id, changes), changes, data.peek(chapter.id, changes))
  const segments: Segment[] = loaded.status === "ready" ? loaded.data.segments : []
  useEffect(() => {
    onPlace?.({ chapterId: chapter.id, at: null })
    return () => onPlace?.(null)
  }, [chapter.id, onPlace])
  const chose = useCallback(
    ({ segmentId, side, words }: Chosen) => onPlace?.({ chapterId: chapter.id, at: { segmentId, side, words: words.slice(0, PLACE_WORDS) } }),
    [chapter.id, onPlace],
  )
  const edits = useSegmentEdits({
    side: "target",
    segments,
    setSegments: (s) => loaded.status === "ready" && loaded.set({ ...loaded.data, segments: s }),
    onChanged,
    onEditing: (segment) => onPlace?.({ chapterId: chapter.id, at: { segmentId: segment.id, side: "target", words: null } }),
  })
  // where each note is in the translation as it is shown (a save on its way included), numbered across the chapter
  const notes = notesOf(segments.map((segment) => ({ id: segment.id, source: segment.sourceDoc, target: edits.sideOf(segment).shown })), loaded.status === "ready" ? loaded.data.notes : [])

  // where each memo is, in the source and in the translation as it is shown
  const memos = memosOf(segments.map((segment) => ({ id: segment.id, source: segment.sourceDoc, target: edits.sideOf(segment).shown })), loaded.status === "ready" ? loaded.data.memos : [])

  const rows = useRef<HTMLDivElement>(null)
  // one popover and one tooltip for all the terms
  const [terms] = useState<TermHandles>(() => ({ form: PopoverPrimitive.createHandle(), tip: TooltipPrimitive.createHandle() }))
  // and for all the memos
  const [memoHandles] = useState<MemoHandles>(() => ({ popover: PopoverPrimitive.createHandle(), tip: TooltipPrimitive.createHandle() }))

  const there = goTo !== null && segments.some((s) => s.id === goTo.segmentId)
  useEffect(() => {
    if (there) document.querySelector(`[data-segment-id="${goTo.segmentId}"]`)?.scrollIntoView({ block: "center" })
  }, [goTo, there])
  // where it opens, once it is shown: where it was come to from elsewhere, else where the translator was in it
  const [opensAt] = useState(goTo ? null : openAt)
  const shown = loaded.status === "ready"
  useEffect(() => {
    if (shown && opensAt !== null) document.querySelector(`[data-segment-id="${opensAt}"]`)?.scrollIntoView({ block: "start" })
  }, [shown, opensAt])

  if (loaded.status === "loading")
    return (
      <div className="flex flex-col gap-6 p-4 pt-0" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="grid grid-cols-[minmax(0,var(--measure))_0.375rem_minmax(0,var(--measure))] justify-center gap-x-4">
            <Skeleton className="h-20" />
            <span />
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
        <SegmentRow key={segment.id} segment={segment} target={edits.sideOf(segment)} notes={notes.get(segment.id)!} memos={memos.get(segment.id)!} glossary={glossary} terms={terms} memoHandles={memoHandles} onSourceSeen={onChanged} onNotesChanged={onChanged} />
      ))}
      <SelectionBar
        root={rows}
        onChoose={chose}
        offer={(chosen, bar) =>
          // nothing to offer, no bar: not an empty one
          offers(chosen) ? (
            <Offered
              // a choice of its own each: what was being written at other words is not carried to these
              key={`${chosen.segmentId}:${chosen.side}:${chosen.at.start}:${chosen.at.end}`}
              chosen={chosen}
              bar={bar}
              glossary={glossary}
              pending={(notes.get(chosen.segmentId)?.notes ?? []).filter((n) => n.note.kind === "author" && n.at === null)}
              onChanged={onChanged}
            />
          ) : null
        }
      />
      <TermPopover handle={terms.form} terms={glossary} onChanged={onChanged} />
      <TermTip handle={terms.tip} />
      <MemoPopover handle={memoHandles.popover} memos={[...memos.values()].flatMap((laid) => laid.memos)} onChanged={onChanged} />
      <MemoTip handle={memoHandles.tip} />
    </div>
  )
}

/** Whether words chosen offer anything (Offered): a term in a source, or a note or a memo where the version is known. */
const offers = (chosen: Chosen) => chosen.version !== null || (chosen.side === "source" && asTerm(chosen.words) !== null)

/** What words chosen offer, in the bar over them. In a source: the glossary, and a memo. In a translation: notes, and a
 *  memo. A note or a memo is at the words counted in the version they were chosen in: in a row that does not say its
 *  version, neither is offered. While one is written in the bar, it has the bar to itself. */
function Offered({ chosen, bar, glossary, pending, onChanged }: { chosen: Chosen; bar: BarControl; glossary: GlossaryTerm[]; pending: NoteInPlace[]; onChanged: () => void }) {
  const [writing, setWriting] = useState<"note" | "memo" | null>(null)
  const at = chosen.version !== null ? { ...chosen.at, expectVersion: chosen.version } : null
  return (
    <>
      {writing !== "memo" && chosen.side === "source" && <AddToGlossary words={chosen.words} glossary={glossary} done={bar.done} onChanged={onChanged} />}
      {writing !== "memo" && chosen.side === "target" && at && (
        <NoteActions segmentId={chosen.segmentId} at={at} words={chosen.words} pending={pending} bar={bar} onChanged={onChanged} onWriting={(is) => setWriting(is ? "note" : null)} />
      )}
      {writing !== "note" && at && <MemoAction segmentId={chosen.segmentId} side={chosen.side} at={at} bar={bar} onChanged={onChanged} onWriting={(is) => setWriting(is ? "memo" : null)} />}
    </>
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
    return (
      <Button variant="ghost" size="xs" className="rounded-full" disabled>
        <HugeiconsIcon icon={BookOpen01Icon} strokeWidth={2} data-icon="inline-start" />
        In glossary
      </Button>
    )
  const add = async () => {
    try {
      await request("setGlossaryTerm", { term, translation: "", aliases: "", kind: "other", was: null })
      done()
      onChanged()
    } catch (e) {
      toast.error(`“${term}” was not added to the glossary`, { description: e instanceof Error ? e.message : String(e) })
    }
  }
  return (
    <Button variant="ghost" size="xs" className="rounded-full" onClick={() => void add()}>
      <HugeiconsIcon icon={BookOpen01Icon} strokeWidth={2} data-icon="inline-start" />
      Add to glossary
    </Button>
  )
}
