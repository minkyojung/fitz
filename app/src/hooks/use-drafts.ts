import { createContext, useContext } from "react"

import { DRAFT_MAX, DRAFT_WORDS_MAX, type Settings } from "@shared/protocol.ts"

import type { Keep } from "@/hooks/use-kept"
import { draftStore, type DraftStore } from "@/lib/drafts"

/** How long the keys are still before what is written in a note is kept: a word is many keys. */
const TYPED_MS = 300

/** The window's notes and term's form written and not yet saved, from what was kept of them (lib/drafts.ts). */
export const newDraftStore = (kept: Pick<Settings, "noteDrafts" | "newNoteDrafts" | "termDraft">, keep: Keep): DraftStore =>
  draftStore(kept, keep, { wait: TYPED_MS, textMax: DRAFT_MAX, wordsMax: DRAFT_WORDS_MAX })

/** Notes drawn apart from the window (the gallery) keep nothing. */
export const DraftsContext = createContext<DraftStore>(newDraftStore({ noteDrafts: null, newNoteDrafts: null, termDraft: null }, () => {}))

export const useDrafts = (): DraftStore => useContext(DraftsContext)
