// The glossary rule, in one place for the server and the page: where a term occurs in the English, and whether a
// translation uses its agreed Korean form. The checks on Claude's translations use it, and the editor's warning will,
// so the two can never disagree. Pure. The rule is the prototype's (its server/agent/glossaryRule.mjs).

/** A glossary entry, as far as the rule needs it. `aliases` are other accepted forms, separated by commas. */
export interface GlossaryEntry {
  term: string
  translation: string
  aliases: string | null
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

/** A term as a whole word, in any case, allowing a possessive or plural tail (Hale's, Hale’s, ledgers). */
export const termPattern = (term: string): RegExp => new RegExp(`(?<![A-Za-z])${escape(term)}(?:[’']s|s)?(?![A-Za-z])`, "i")

/** Where a term is in a text. */
export interface TermPlace<E extends GlossaryEntry> {
  start: number
  end: number
  entry: E
}

/** Every place of every term in a text, in the order of the text; of those that begin together, the longest first. Terms
 *  may overlap (one within another): each is given, as the checks look at each. */
export function findTerms<E extends GlossaryEntry>(text: string, entries: E[]): TermPlace<E>[] {
  return entries
    .filter((entry) => entry.term.trim())
    .flatMap((entry) => [...text.matchAll(new RegExp(termPattern(entry.term), "gi"))].map((m) => ({ start: m.index, end: m.index + m[0].length, entry })))
    .sort((a, b) => a.start - b.start || b.end - a.end)
}

/** An entry's other forms as they are kept: each without the space around it, once, separated by commas. */
export const tidyAliases = (aliases: string | null) => [...new Set(acceptedForms({ term: "", translation: "", aliases }))].join(", ")

/** The Korean forms a translation may use for an entry: its agreed translation, then its aliases. */
export const acceptedForms = (entry: GlossaryEntry): string[] =>
  [entry.translation, ...(entry.aliases ?? "").split(",")].map((form) => form.trim()).filter(Boolean)

/** Of the entries whose term occurs in the source, those none of whose accepted forms is in the translation. An entry
 *  with no agreed form yet is not judged, nor is a paragraph with no translation. Korean particles attach to the word
 *  (감찰관은), so a form is looked for anywhere in the text. */
export function missingForms<E extends GlossaryEntry>(entries: E[], target: string): E[] {
  if (!target.trim()) return []
  const seen = new Set<string>()
  return entries.filter((entry) => {
    if (seen.has(entry.term) || !entry.translation.trim()) return false
    seen.add(entry.term)
    return !acceptedForms(entry).some((form) => target.includes(form))
  })
}
