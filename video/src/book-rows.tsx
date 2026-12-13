import { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip"
import type { ReactNode } from "react"

import { findTerms } from "@shared/glossary-rule.ts"
import type { NoteMark } from "@shared/note-marks.ts"
import type { Doc } from "@shared/protocol.ts"
import type { Shade } from "@shared/text-layers.ts"

import { DocText } from "@/components/doc-text"
import { NoteList } from "@/components/note-list"
import { NoteMarks } from "@/components/note-mark"
import { SegmentRow } from "@/components/segment-row"
import { TermMark, type TermHandles } from "@/components/term-mark"
import { TintedWords } from "@/components/tinted-words"

import { docOf, glossary, laidOut, segment } from "./demo-book"

const none = () => {}
/** The one popover and tooltip of a chapter's terms (chapter-view.tsx): neither is opened in a still. */
const terms: TermHandles = { form: PopoverPrimitive.createHandle(), tip: TooltipPrimitive.createHandle() }

/** A chapter's paragraphs `from`…`to` as its view draws them (chapter-view.tsx): each the app's own row, read, not
 *  edited. `top` is how far the first is scrolled up past the top of the middle. `instead` draws a paragraph otherwise
 *  (one being typed into). */
export function BookRows({ laid, from, to, top = 0, instead = {} }: {
  laid: ReturnType<typeof laidOut>
  from: number
  to: number
  top?: number
  instead?: Partial<Record<number, ReactNode>>
}) {
  const shown = laid.segments.filter((s) => s.id >= from && s.id <= to)
  return (
    <div className="flex flex-col px-4 pb-8" style={{ marginTop: -top }}>
      {shown.map((s) =>
        instead[s.id] ?? (
          <SegmentRow
            key={s.id}
            segment={s}
            target={{ shown: laid.shown(s), draft: null, editing: null, onEdit: none, onLeave: none, onCancel: none, onDraft: none, onDiscard: none }}
            notes={laid.notes.get(s.id)!}
            memos={laid.memos.get(s.id)!}
            glossary={glossary}
            terms={terms}
            onSourceSeen={none}
            onNotesChanged={none}
          />
        ),
      )}
    </div>
  )
}

/** A paragraph not yet translated, its translation being typed in place: the row as segment-row.tsx draws it while its
 *  translation is open in the editor — which is the reader's own classes, so nothing moves — with `typed` in it, the
 *  caret after it, and the syllable still being composed (`composing`, the last characters, underlined as the Korean
 *  input method has it). Drawn from SegmentRow's parts and classes, as the editor's text cannot be given from outside
 *  and its caret is the browser's, which blinks. The source's terms are marked as the row marks them: none missing,
 *  as what is typed and not saved is not judged. */
export function TypingRow({ id, typed, composing = 0, laid }: { id: number; typed: string; composing?: number; laid: ReturnType<typeof laidOut> }) {
  const s = segment(id)
  const notes = laid.notes.get(id)!
  const places = findTerms(s.sourceText, glossary)
  const shade = (words: ReactNode, tints: string[]) => (tints.includes("composing") ? <span className="underline decoration-1 underline-offset-[0.2em]">{words}</span> : <TintedWords tints={tints}>{words}</TintedWords>)
  const doc: Doc = docOf(typed)
  const marked: Shade[] = composing ? [{ start: typed.length - composing, end: typed.length, tint: "composing" }] : []
  return (
    <article data-segment-id={id} data-status={s.status} className="grid grid-cols-[minmax(0,var(--measure))_0.375rem_minmax(0,var(--measure))] justify-center gap-x-4 py-4">
      <div data-side="source" lang="en" className="flex min-w-0 flex-col gap-2 text-sm">
        <div className="reading flex min-w-0 flex-col gap-2">
          <DocText
            doc={s.sourceDoc}
            spans={places.map(({ start, end, entry }) => ({ start, end, value: entry }))}
            mark={(entries, text) => <TermMark entries={entries} missing={new Set()} handles={terms}>{text}</TermMark>}
            shades={notes.sourcePlaces.map((place) => ({ ...place, tint: "note" }))}
            shade={shade}
            points={notes.sourcePlaces.map((place) => ({ at: place.end, value: place.value }))}
            point={(marks: NoteMark[]) => <NoteMarks marks={marks} />}
          />
        </div>
      </div>
      <span role="img" aria-label="Not translated" className="mt-2 size-1.5 rounded-full bg-border" />
      <div className="flex min-w-0 flex-col gap-2">
        {/* the editor's element: the reader's classes, no outline */}
        <div data-side="target" data-translated="false" lang="ko" className="reading flex min-w-0 flex-col gap-2 outline-none">
          <DocText doc={doc} shades={marked} shade={shade} points={[{ at: typed.length, value: "caret" }]} point={() => <Caret />} />
        </div>
        <NoteList segmentId={id} notes={notes.notes} onChanged={none} />
      </div>
    </article>
  )
}

/** The caret, where the next character goes: a thin bar as tall as the line's letters, out of the flow. */
function Caret() {
  return (
    <span aria-hidden className="relative">
      <span className="absolute top-[0.12em] -left-px h-[1.25em] w-[1.5px] bg-foreground" />
    </span>
  )
}
