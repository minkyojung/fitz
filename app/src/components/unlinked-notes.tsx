import { toast } from "sonner"

import type { Note, Segment } from "@shared/protocol.ts"

import { Button } from "@/components/ui/button"
import { ApiError, request } from "@/data/api"

/** The author's notes the import could not tie to a paragraph, over the review stage's list, where the scan shows where
 *  the book has them: each with its words and its text, to be tied to the paragraph chosen. Shut until opened; gone once
 *  none is left. ⌘Z unties a note tied here. */
export function UnlinkedNotes({ notes, chosen, onChanged }: { notes: Note[]; chosen: Segment | null; onChanged: () => void }) {
  if (!notes.length) return null
  const tie = async (note: Note) => {
    if (!chosen) return
    try {
      await request("linkNote", { id: note.id, segmentId: chosen.id })
    } catch (e) {
      const changed = e instanceof ApiError && e.status === 409
      toast[changed ? "warning" : "error"](changed ? "The note was tied elsewhere meanwhile" : "The note was not tied", { description: e instanceof Error ? e.message : String(e) })
    }
    onChanged()
  }
  return (
    <details data-unlinked-notes className="shrink-0 border-b text-sm">
      <summary className="cursor-pointer px-3 py-2 text-muted-foreground select-none hover:text-foreground">
        {notes.length} author's note{notes.length > 1 ? "s" : ""} not tied to a paragraph
      </summary>
      <ul className="no-scrollbar flex max-h-72 flex-col gap-3 overflow-auto px-3 pb-3">
        {notes.map((note) => (
          <li key={note.id} data-unlinked-note={note.id} className="flex flex-col gap-1">
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <span className="tabular-nums">{note.page ? `Notes, p. ${note.page}` : "No page"}</span>
              {note.quote && <span data-quote lang="en" className="min-w-0 truncate font-medium text-foreground">“{note.quote}”</span>}
              <Button variant="outline" size="xs" className="ml-auto shrink-0" disabled={!chosen} title={chosen ? `${chosen.sourceText.slice(0, 80)}…` : "Choose a paragraph first"} onClick={() => void tie(note)}>
                Tie to chosen paragraph
              </Button>
            </div>
            <p data-note-body lang="en" className="reading text-[13px] text-muted-foreground">{note.bodySource}</p>
          </li>
        ))}
      </ul>
    </details>
  )
}
