import { Delete02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import { toast } from "sonner"

import type { NoteInPlace } from "@shared/note-marks.ts"
import type { Note } from "@shared/protocol.ts"

import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { ApiError, request } from "@/data/api"
import { useDrafts } from "@/hooks/use-drafts"
import type { NewNoteDraft } from "@/lib/drafts"

/** A paragraph's notes under its translation, as a book's footnotes are under its page, in the order they are marked:
 *  an author's note in English, and its translation to write (exported in English until it is); a translator's note to
 *  write, or take away (⌘Z brings it back). Last, a translator's note written at some words and not yet added — its bar
 *  gone with a reload, a press elsewhere, or a refusal — while it is not being written in the bar. */
export function NoteList({ segmentId, notes, onChanged }: { segmentId: number; notes: NoteInPlace[]; onChanged: () => void }) {
  const drafts = useDrafts()
  const waiting = useSyncExternalStore(drafts.subscribe, () => (drafts.writing() === segmentId ? undefined : drafts.newNote(segmentId)))
  if (!notes.length && !waiting) return null
  return (
    <ul data-notes aria-label="Notes" className="flex flex-col gap-2 border-t border-dashed pt-2">
      {notes.map((n) => <NoteItem key={n.note.id} placed={n} onChanged={onChanged} />)}
      {waiting && <NewNoteDraftItem segmentId={segmentId} draft={waiting} onChanged={onChanged} />}
    </ul>
  )
}

/** A translator's note written at some words and not yet added: added there as it is, or let go. Refused because the
 *  paragraph changed since the words were chosen, it stays, to be added at words chosen again. */
function NewNoteDraftItem({ segmentId, draft, onChanged }: { segmentId: number; draft: NewNoteDraft; onChanged: () => void }) {
  const drafts = useDrafts()
  const add = async () => {
    try {
      await request("addNote", { segmentId, at: draft.at, body: draft.text.trim() })
      drafts.setNewNote(segmentId, null)
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) toast.warning("The paragraph changed since the words were chosen", { description: "Choose them again: what you wrote is kept here, and opens in the bar." })
      else toast.error("The note was not added", { description: e instanceof Error ? e.message : String(e) })
    }
    onChanged()
  }
  return (
    <li data-new-note-draft className="flex flex-col gap-1 text-xs">
      <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
        <span className="font-medium text-foreground">*</span>
        <span>Translator's note</span>
        <span aria-hidden>·</span>
        <span lang="ko" className="min-w-0 truncate">“{draft.words}”</span>
      </div>
      <Textarea
        value={draft.text}
        lang="ko"
        rows={1}
        aria-label="Translator's note not yet added"
        className="reading min-h-0 rounded-md bg-transparent px-2 py-1 text-[13px]/relaxed hover:bg-input/50 focus-visible:bg-input/50 md:text-[13px]/relaxed"
        onChange={(event) => drafts.setNewNote(segmentId, { ...draft, text: event.target.value })}
      />
      <Unsaved>
        <Button variant="outline" size="xs" disabled={!draft.text.trim()} onClick={() => void add()}>Add note</Button>
        <Button variant="ghost" size="xs" onClick={() => drafts.setNewNote(segmentId, null)}>Discard</Button>
      </Unsaved>
    </li>
  )
}

/** Said of what was written and not yet saved, as a paragraph's draft is: and what is done with it. */
function Unsaved({ children }: { children: ReactNode }) {
  return (
    <div data-draft className="flex items-center gap-2 text-xs text-muted-foreground">
      <span>Unsaved draft</span>
      {children}
    </div>
  )
}

function NoteItem({ placed: { note, label, at, lost }, onChanged }: { placed: NoteInPlace; onChanged: () => void }) {
  const translator = note.kind === "translator"
  const remove = async () => {
    try {
      await request("deleteNote", { id: note.id, was: note.body ?? "" })
      onChanged()
    } catch (e) {
      toast.error("The note was not taken away", { description: e instanceof Error ? e.message : String(e) })
      onChanged()
    }
  }
  return (
    <li data-note-id={note.id} className="flex flex-col gap-1 text-xs">
      <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
        <span data-note-label className="font-medium text-foreground tabular-nums">{label}</span>
        <span>{translator ? "Translator's note" : "Author's note"}</span>
        <span aria-hidden>·</span>
        <span data-note-place lang={at !== null ? "ko" : undefined} className="min-w-0 truncate">
          {at !== null ? `“${note.targetAnchor!.exact}”` : lost ? "words gone" : "not placed"}
        </span>
        {/* the import could not tie it: this paragraph is its guess, until it is tied on the review stage */}
        {!note.linked && <span data-note-guessed className="shrink-0 text-amber-700 dark:text-amber-500">paragraph guessed</span>}
        {translator && (
          <Button variant="ghost" size="icon-xs" className="ml-auto shrink-0" aria-label="Delete note" title="Delete note" onClick={() => void remove()}>
            <HugeiconsIcon icon={Delete02Icon} strokeWidth={2} />
          </Button>
        )}
      </div>
      {!translator && <p data-note-source lang="en" className="reading text-[13px] text-muted-foreground">{note.bodySource}</p>}
      <NoteField note={note} label={label} onChanged={onChanged} />
    </li>
  )
}

/** The note's text as it is written: the server's while nothing is being written; what is being written, kept, while it
 *  is. Left, or ⌘Enter: saved, on top of what this field last knew the server to hold — changed elsewhere meanwhile, the
 *  server refuses, and what was written stays with the reason, to be saved again on top. Escape: dropped. What is
 *  written is kept as it is written (lib/drafts.ts): after a reload, or a save that failed, it is there, said unsaved. */
function NoteField({ note, label, onChanged }: { note: Note; label: string; onChanged: () => void }) {
  const translator = note.kind === "translator"
  const drafts = useDrafts()
  // written before and not saved — unless it is what the note says now
  const [opened] = useState(() => {
    const draft = drafts.note(note.id)
    return draft && draft.text !== (note.body ?? "") ? draft : null
  })
  useEffect(() => {
    if (!opened && drafts.note(note.id)) drafts.setNote(note.id, null)
  }, [opened, drafts, note.id])
  const [text, setText] = useState(opened?.text ?? note.body ?? "")
  /** What is written is not saved, and is not being written: said so, with what is done with it. */
  const [unsaved, setUnsaved] = useState(opened !== null)
  const [writing, setWriting] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  /** Refused as changed elsewhere: what was written is kept, and saving again goes on top of what is there now. */
  const [clashed, setClashed] = useState(false)
  /** What the server holds, as far as this field knows: what it was given while nothing was being written, or what it
   *  saved. The save sends it, and is refused if it is not what is there — so a change made elsewhere while this was
   *  being written is not saved over unseen. */
  const [known, setKnown] = useState<string | null>(opened ? opened.was : note.body)
  const dropping = useRef(false)

  // what the server holds now, shown while nothing is being written or kept
  const [seen, setSeen] = useState(note.body)
  if (note.body !== seen) {
    setSeen(note.body)
    if (!writing && !clashed && !unsaved) {
      setText(note.body ?? "")
      setKnown(note.body)
    }
  }

  /** Nothing written is left unsaved: saved, let go, or the same as what is there. */
  const settled = () => {
    drafts.setNote(note.id, null)
    setUnsaved(false)
  }
  const write = (next: string) => {
    setText(next)
    const was = clashed ? note.body : known
    drafts.setNote(note.id, next === (was ?? "") && !clashed ? null : { text: next, was })
  }
  /** Let go of what was written: the note as the server has it. */
  const drop = () => {
    setText(note.body ?? "")
    setKnown(note.body)
    setClashed(false)
    setProblem(null)
    settled()
  }

  const save = async () => {
    const body = text.trim()
    const was = clashed ? note.body : known
    if (body === (was ?? "") && !clashed) return settled()
    if (translator && !body) {
      setText(was ?? "")
      setProblem("A translator's note can't be empty: delete it instead.")
      return settled()
    }
    try {
      await request("setNoteBody", { id: note.id, body, was })
      setKnown(body || null)
      setClashed(false)
      setProblem(null)
      settled()
      onChanged()
    } catch (e) {
      // not saved: what was written stays, kept, said unsaved
      setUnsaved(true)
      if (e instanceof ApiError && e.status === 409) {
        setClashed(true)
        setProblem(null)
        onChanged()
      } else setProblem(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <>
      <Textarea
        value={text}
        lang="ko"
        rows={1}
        aria-label={translator ? "Translator's note" : `Translation of note ${label}`}
        placeholder={translator ? "Translator's note…" : "Translation of the note… (exported in English until you write it)"}
        className="reading min-h-0 rounded-md bg-transparent px-2 py-1 text-[13px]/relaxed hover:bg-input/50 focus-visible:bg-input/50 md:text-[13px]/relaxed"
        onChange={(event) => write(event.target.value)}
        onFocus={() => setWriting(true)}
        onBlur={() => {
          setWriting(false)
          if (dropping.current) {
            dropping.current = false
            return
          }
          void save()
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            event.currentTarget.blur()
          } else if (event.key === "Escape") {
            event.preventDefault()
            dropping.current = true
            drop()
            event.currentTarget.blur()
          }
        }}
      />
      {(clashed || problem) && (
        <p data-note-problem role="status" className="text-destructive">
          {clashed ? `Changed elsewhere meanwhile; it is now “${note.body ?? ""}”. What you wrote is kept: save it again to put it on top.` : problem}
        </p>
      )}
      {unsaved && !writing && (
        <Unsaved>
          <Button variant="outline" size="xs" onClick={() => void save()}>Save</Button>
          <Button variant="ghost" size="xs" onClick={drop}>Discard</Button>
        </Unsaved>
      )}
    </>
  )
}
