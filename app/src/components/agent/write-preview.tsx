import type { Ask } from "@shared/live-protocol.ts"

import { DiffWords } from "@/components/diff-words"

/** What Claude asks to do with each tool that writes. */
const ASKS: Record<Ask["tool"], string> = {
  set_translation: "Write the translation of",
  edit_translation: "Change words in the translation of",
  set_glossary_term: "Set the glossary's form for",
  add_translator_note: "Add a translator's note to",
  set_note: "Write a note of",
}
/** A term's forms as one line: the agreed form, then the others accepted. */
const formsOf = ({ translation, aliases }: { translation: string; aliases: string }) => (aliases ? `${translation || "—"} (also ${aliases})` : translation || "—")

/** What a write would do, as the card shows it: by what it writes. */
export function WriteShown({ tool, preview }: Pick<Ask, "tool" | "preview">) {
  switch (preview.kind) {
    case "translation": {
      const { segmentId, before, after, status, demoted } = preview
      return (
        <>
          <div className="text-xs font-medium">
            {ASKS[tool]} ¶{segmentId}?{demoted && <span className="font-normal text-muted-foreground"> It is {status}, and becomes a draft.</span>}
          </div>
          <p data-diff lang="ko" className="reading text-sm/relaxed">
            {/* a first translation is all new: shown as it is, not as one long insertion */}
            {before ? <DiffWords before={before} after={after} /> : after}
          </p>
        </>
      )
    }
    case "note": {
      const { segmentId, noteId, noteKind, quote, source, before, after } = preview
      const what = noteId === null ? ASKS[tool] : noteKind === "author" ? "Translate the author's note on" : "Change the translator's note on"
      return (
        <>
          <div className="text-xs font-medium">
            {what} ¶{segmentId}?{quote && <span className="font-normal text-muted-foreground"> At “<span lang="ko">{quote}</span>”.</span>}
          </div>
          {source && <p data-source lang="en" className="reading text-[13px] text-muted-foreground">{source}</p>}
          <p data-diff lang="ko" className="reading text-sm/relaxed">
            {before ? <DiffWords before={before} after={after} /> : after}
          </p>
        </>
      )
    }
    case "term": {
      const { term, before, after } = preview
      return (
        <>
          <div className="text-xs font-medium">
            {before ? <>{ASKS[tool]} <span lang="en">“{term}”</span>?</> : <>Add <span lang="en">“{term}”</span> to the glossary?</>}
            {before && before.kind !== after.kind && <span className="font-normal text-muted-foreground"> It names {after.kind}, not {before.kind}.</span>}
          </div>
          {/* a term is short: its forms side by side, the old struck out, read at a glance */}
          <p data-diff lang="ko" className="text-sm">
            {before ? (
              <>
                <del className="text-muted-foreground">{formsOf(before)}</del> → <ins className="no-underline">{formsOf(after)}</ins>
              </>
            ) : (
              formsOf(after)
            )}
          </p>
        </>
      )
    }
  }
}

/** What the card is said to be, to a screen reader. */
export const askLabel = (preview: Ask["preview"]) =>
  preview.kind === "term" ? `Claude asks to set the glossary's “${preview.term}”` : preview.kind === "note" ? `Claude asks to write a note of ¶${preview.segmentId}` : `Claude asks to write ¶${preview.segmentId}`
