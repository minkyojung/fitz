import { useMemo } from "react"

import { docText } from "@shared/doc.ts"
import type { NoteInPlace, NoteMark } from "@shared/note-marks.ts"
import type { Point, Span } from "@shared/text-layers.ts"
import { findTerms, missingForms } from "@shared/glossary-rule.ts"
import type { Doc, GlossaryTerm, Segment } from "@shared/protocol.ts"

import { DocText } from "@/components/doc-text"
import { NoteList } from "@/components/note-list"
import { NoteMarks, NoteWords } from "@/components/note-mark"
import { SegmentEditor } from "@/components/segment-editor"
import { SourceChangedMark } from "@/components/source-changed-mark"
import { TermMark, type TermHandles } from "@/components/term-mark"
import { Button } from "@/components/ui/button"
import { type SideEdit } from "@/hooks/use-segment-edits"
import { caretAt } from "@/lib/caret"
import { cn } from "@/lib/utils"

const KIND_STYLE: Record<Segment["kind"], string> = {
  paragraph: "",
  heading: "text-base font-medium",
  blockquote: "border-l-2 pl-4",
  caption: "text-xs text-muted-foreground",
  // its line breaks are kept by .reading, in the reader as in the editor
  verse: "",
}
const STATUS_LABEL: Record<Segment["status"], string> = { untranslated: "Not translated", draft: "Draft", reviewed: "Reviewed", final: "Final" }
const STATUS_DOT: Record<Segment["status"], string> = { untranslated: "bg-border", draft: "bg-muted-foreground/50", reviewed: "bg-primary", final: "bg-primary" }

const EMPTY: Doc = { type: "doc", content: [{ type: "paragraph" }] }

/** One paragraph: its source, its status, its translation — which a click opens for editing. */
export function SegmentRow({ segment, target: t, notes, glossary, terms, onSourceSeen, onNotesChanged }: {
  segment: Segment
  target: SideEdit
  /** The paragraph's notes, and their marks in the translation shown (shared/note-marks.ts). */
  notes: { notes: NoteInPlace[]; points: Point<NoteMark>[]; sourcePlaces: Span<NoteMark>[]; targetPlaces: Span<NoteMark>[] }
  /** The book's terms, marked where they are in the source. */
  glossary: GlossaryTerm[]
  terms: TermHandles
  /** Called once the translator has looked at how the paragraph's source changed under its translation. */
  onSourceSeen: () => void
  /** Called once a note of the paragraph was changed, or taken away. */
  onNotesChanged: () => void
}) {
  const target = t.shown
  const { draft, editing, onEdit, onLeave, onCancel, onDraft, onDiscard } = t
  const places = useMemo(() => findTerms(segment.sourceText, glossary), [segment.sourceText, glossary])
  // what is saved is judged, not what is being typed
  const missing = new Set(target ? missingForms(places.map((place) => place.entry), docText(target)) : [])
  // The words of either side, read or edited: one rule for both (.reading), so that an editor opened on them moves no
  // line. Only the words: a button beside them keeps the app's own font.
  const words = cn("reading flex min-w-0 flex-col gap-2", KIND_STYLE[segment.kind])
  return (
    <article
      data-segment-id={segment.id}
      // what words chosen in it are counted in: a note placed at them is refused if the paragraph changed since
      data-version={segment.version}
      data-status={segment.status}
      // the source and its translation a line's measure wide each (--measure), in the middle: a narrow window halves
      className="grid grid-cols-[minmax(0,var(--measure))_0.375rem_minmax(0,var(--measure))] justify-center gap-x-4 py-4"
    >
      <div data-side="source" lang="en" className="flex min-w-0 flex-col gap-2 text-sm">
        <div className={words}>
          <DocText
            doc={segment.sourceDoc}
            spans={places.map(({ start, end, entry }) => ({ start, end, value: entry }))}
            mark={(entries, text) => <TermMark entries={entries} missing={missing} handles={terms}>{text}</TermMark>}
            // its author's notes where the book has them: the words they quote shaded, their numbers after them — the
            // numbers they have in the translation, to place them there
            shades={notes.sourcePlaces}
            shade={(words) => <NoteWords>{words}</NoteWords>}
            points={notes.sourcePlaces.map((place) => ({ at: place.end, value: place.value }))}
            point={(marks: NoteMark[]) => <NoteMarks marks={marks} />}
          />
        </div>
        {segment.sourceBefore !== null && <SourceChangedMark segmentId={segment.id} before={segment.sourceBefore} after={segment.sourceText} onSeen={onSourceSeen} />}
      </div>
      <span role="img" aria-label={STATUS_LABEL[segment.status]} title={STATUS_LABEL[segment.status]} className={cn("mt-2 size-1.5 rounded-full", STATUS_DOT[segment.status])} />
      {/* the translation, read or edited, and under it the paragraph's notes, whichever it is */}
      <div className="flex min-w-0 flex-col gap-2">
        {editing ? (
          <div data-side="target" data-translated={target !== null}>
            <SegmentEditor lang="ko" doc={editing.doc ?? EMPTY} caret={editing.caret} className={cn(words, "outline-none")} onLeave={onLeave} onCancel={onCancel} onDraft={onDraft} />
          </div>
        ) : (
          <div
            data-side="target"
            data-translated={target !== null}
            lang="ko"
            className={cn(words, "cursor-text", target === null && "text-muted-foreground")}
            onClick={(event) => {
              // words dragged over to copy are a selection, not a wish to edit
              if (!window.getSelection()?.isCollapsed) return
              onEdit(target ? caretAt(event) : "end")
            }}
          >
            {/* its notes as in the source: the words each was placed at shaded, its number after them */}
            {target ? <DocText doc={target} shades={notes.targetPlaces} shade={(words) => <NoteWords>{words}</NoteWords>} points={notes.points} point={(marks: NoteMark[]) => <NoteMarks marks={marks} />} /> : "Not translated"}
          </div>
        )}
        {!editing && draft && (
          <div data-draft className="flex items-center gap-2 text-xs text-muted-foreground">
            <span>Unsaved draft{draft.changedSince && " — the paragraph changed since"}</span>
            <Button variant="outline" size="xs" onClick={() => onEdit("end")}>Resume</Button>
            <Button variant="ghost" size="xs" onClick={onDiscard}>Discard</Button>
          </div>
        )}
        <NoteList segmentId={segment.id} notes={notes.notes} onChanged={onNotesChanged} />
      </div>
    </article>
  )
}
