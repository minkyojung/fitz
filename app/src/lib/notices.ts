// What Claude Code says beside the conversation, said for the panel (notices.test.ts): a refusal, its notices, and
// what of the conversation it could not save. Shapes as the SDK's messages have them (0.3.332); types only from
// elsewhere: Node runs the test without the page's import aliases.

/** A model that declined to answer (system/model_refusal_fallback, model_refusal_no_fallback): the model, the one
 *  that answered in its place if one did, and the API's own words on why — prose to show, never to read. */
export interface Refusal {
  model: string
  fallback: string | null
  explanation: string | null
}

/** A refusal, said: models by their names (shared/model-name.ts). */
export function refusalSaid({ model, fallback, explanation }: Refusal, name: (model: string) => string): { title: string; description: string | null } {
  const why = explanation?.trim() || null
  if (fallback) return { title: `${name(model)} declined this · ${name(fallback)} answered`, description: why }
  return { title: "Claude declined to answer this", description: why ?? "Try asking another way." }
}

/** A line Claude Code puts in the conversation (system/informational), by how loud it is: "info" it shows only in its
 *  own transcript view, so it is not shown. */
export type NoticeLevel = "info" | "notice" | "suggestion" | "warning"

/** What Claude Code could not save (system/session_writes_lost): why, and what. */
export interface WritesLost {
  code: string
  what: string[]
}

/** What could not be saved, said — when it is the conversation: Claude Code's own settings (global_config) are not the
 *  translator's to see to. */
export function writesLostSaid({ code, what }: WritesLost): { title: string; description: string } | null {
  if (!what.includes("transcript")) return null
  const why = code === "ENOSPC" ? "The disk is full." : code === "EDQUOT" ? "The disk quota is used up." : `It could not be written (${code}).`
  return { title: "Part of this conversation was not saved", description: `${why} Opened again, the conversation may be missing what was said last.` }
}
