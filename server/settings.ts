// The app's settings: how its window is laid out and where the translator was, kept between launches in a file of its
// own. They are the app's and not the book's: no change of them is logged, and ⌘Z takes none back. The page cannot keep
// them itself — a browser keeps what it stores by address, and the server's port is another at every launch.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"

import { Settings } from "../shared/protocol.ts"

/** Every setting, none of them set. */
export const NOTHING_SET: Settings = { claudeWidth: null, claudeOpen: null, sidebarOpen: null, scanSize: null, view: null, conversationId: null, claudeDraft: null, noteDrafts: null, newNoteDrafts: null, termDraft: null, lastChoice: null, newConversationChoice: null, principlesDraft: null }
const KEYS = Object.keys(Settings.shape) as (keyof Settings)[]

export type SettingsStore = ReturnType<typeof openSettings>

/** The settings in the file at `path`. A file that is not there, or cannot be read as settings, is nothing set; a
 *  setting in it that cannot be read is that one not set. Either is said with `say`, and never an error: the book is
 *  opened whatever became of how the window was laid out. */
export function openSettings(path: string, say: (words: string) => void = console.error) {
  // what the file holds: the settings this app knows and could read, among whatever else a later app wrote
  let kept: Record<string, unknown> = {}
  try {
    const read: unknown = JSON.parse(readFileSync(path, "utf8"))
    if (typeof read !== "object" || read === null || Array.isArray(read)) throw new Error("they are not an object")
    const file = read as Record<string, unknown>
    const unread = KEYS.filter((key) => key in file && !Settings.shape[key].safeParse(file[key]).success)
    kept = Object.fromEntries(Object.entries(file).filter(([key]) => !(unread as string[]).includes(key)))
    if (unread.length > 0) say(`the settings at ${path} held ${unread.join(", ")} as this app cannot read them: they are not set`)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") say(`the settings at ${path} could not be read and are begun again: ${e instanceof Error ? e.message : String(e)}`)
  }
  const known = (): Settings => Settings.parse({ ...NOTHING_SET, ...Object.fromEntries(KEYS.filter((key) => key in kept).map((key) => [key, kept[key]])) })
  return {
    get: known,
    /** Keep these; what is not named stays as it was. */
    save(some: Partial<Settings>): Settings {
      const next = { ...kept, ...some }
      // written under a name of its own first, then renamed: a write cut short never stands in the file's place
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(`${path}.partial`, JSON.stringify(next, null, 2))
      renameSync(`${path}.partial`, path)
      kept = next
      return known()
    },
  }
}
