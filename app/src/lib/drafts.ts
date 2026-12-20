import type { Settings } from "@shared/protocol.ts"

type Kept = Pick<Settings, "noteDrafts" | "newNoteDrafts" | "termDraft" | "principlesDraft">
/** A note's words being written, and what it said as the writing began. */
export type NoteDraft = NonNullable<Settings["noteDrafts"]>[string]
/** A translator's note being written at some words: while it is written its text may be nothing yet. */
export type NewNoteDraft = NonNullable<Settings["newNoteDrafts"]>[string]
/** A term's form filled in, and what the glossary had of it. */
export type TermDraft = NonNullable<Settings["termDraft"]>

/** Notes, a term's form, and the translator's principles, written and not yet saved (docs/view-state.md §3.3): held here, out of what is drawn — a key is not a drawing
 *  of the window — and kept once the keys are still `wait` ms, or at once as one goes (saved, or let go), so that it
 *  does not come back with a reload. What is said of the new notes is heard (`subscribe`): the paragraph shows one that
 *  waits; a note's own words are read once, as its field opens. */
export function draftStore(kept: Kept, keep: (some: Kept) => void, { wait, textMax, wordsMax, principlesMax }: {
  wait: number
  /** The most of a text, of the words a new note is at, and of the principles, that is kept (protocol.ts's DRAFT_MAX,
   *  DRAFT_WORDS_MAX, PRINCIPLES_MAX). */
  textMax: number
  wordsMax: number
  principlesMax: number
}) {
  const notes = new Map(Object.entries(kept.noteDrafts ?? {}).map(([id, draft]) => [Number(id), draft]))
  const newNotes = new Map(Object.entries(kept.newNoteDrafts ?? {}).map(([id, draft]) => [Number(id), draft]))
  let termDraft = kept.termDraft
  let principlesDraft = kept.principlesDraft
  let writing: number | null = null
  let changed = false
  let still: ReturnType<typeof setTimeout> | undefined
  const listeners = new Set<() => void>()
  const told = () => listeners.forEach((listener) => listener())

  const keepNow = () => {
    clearTimeout(still)
    if (!changed) return
    changed = false
    const noteDrafts = [...notes].map(([id, { text, was }]) => [String(id), { text: text.slice(0, textMax), was }] as const)
    const newNoteDrafts = [...newNotes]
      .filter(([, { text }]) => text.trim())
      .map(([id, { at, words, text }]) => [String(id), { at, words: words.slice(0, wordsMax), text: text.slice(0, textMax) }] as const)
    keep({ noteDrafts: noteDrafts.length ? Object.fromEntries(noteDrafts) : null, newNoteDrafts: newNoteDrafts.length ? Object.fromEntries(newNoteDrafts) : null, termDraft, principlesDraft: principlesDraft?.slice(0, principlesMax) ?? null })
  }
  /** Kept once the keys are still, when something is written; at once when it goes, or is nothing. */
  const changes = (something: boolean) => {
    changed = true
    clearTimeout(still)
    if (something) still = setTimeout(keepNow, wait)
    else keepNow()
  }

  return {
    note: (noteId: number): NoteDraft | undefined => notes.get(noteId),
    setNote(noteId: number, draft: NoteDraft | null): void {
      if (draft) notes.set(noteId, draft)
      else notes.delete(noteId)
      changes(draft !== null)
    },
    newNote: (segmentId: number): NewNoteDraft | undefined => newNotes.get(segmentId),
    setNewNote(segmentId: number, draft: NewNoteDraft | null): void {
      if (draft) newNotes.set(segmentId, draft)
      else newNotes.delete(segmentId)
      changes(draft !== null && draft.text.trim() !== "")
      told()
    },
    /** The term's form filled in, read as it opens: one is open at a time. */
    term: (): TermDraft | null => termDraft,
    setTerm(draft: TermDraft | null): void {
      termDraft = draft
      changes(draft !== null)
    },
    /** The translator's principles being written in the settings, read as they open. */
    principles: (): string | null => principlesDraft,
    setPrinciples(draft: string | null): void {
      principlesDraft = draft
      changes(draft !== null)
    },
    /** The paragraph whose new note is being written in the bar, if one is: it is not shown under the paragraph too. */
    writing: (): number | null => writing,
    setWriting(segmentId: number | null): void {
      writing = segmentId
      told()
    },
    subscribe(listener: () => void): () => void {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    /** The page is going: what waits for the keys to be still is kept now. */
    keepNow,
  }
}

export type DraftStore = ReturnType<typeof draftStore>
