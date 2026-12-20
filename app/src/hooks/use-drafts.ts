import { createContext, useContext } from "react"

import { DRAFT_MAX, DRAFT_WORDS_MAX, PRINCIPLES_MAX, type Settings } from "@shared/protocol.ts"

import type { Keep } from "@/hooks/use-kept"
import { draftStore, type DraftStore } from "@/lib/drafts"

/** How long the keys are still before what is written in a note is kept: a word is many keys. */
const TYPED_MS = 300

/** The window's notes, term's form and principles written and not yet saved, from what was kept of them (lib/drafts.ts). */
export const newDraftStore = (kept: Pick<Settings, "noteDrafts" | "newNoteDrafts" | "termDraft" | "principlesDraft">, keep: Keep): DraftStore =>
  draftStore(kept, keep, { wait: TYPED_MS, textMax: DRAFT_MAX, wordsMax: DRAFT_WORDS_MAX, principlesMax: PRINCIPLES_MAX })

/** Notes drawn apart from the window (the gallery) keep nothing. */
export const DraftsContext = createContext<DraftStore>(newDraftStore({ noteDrafts: null, newNoteDrafts: null, termDraft: null, principlesDraft: null }, () => {}))

export const useDrafts = (): DraftStore => useContext(DraftsContext)
