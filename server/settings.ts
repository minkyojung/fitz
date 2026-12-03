// The app's settings: how its window is laid out, kept between launches in a file of its own. They are the app's and
// not the book's: no change of them is logged, and ⌘Z takes none back. The page cannot keep them itself — a browser
// keeps what it stores by address, and the server's port is another at every launch.
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"

import { z } from "zod"

import { Settings } from "../shared/protocol.ts"

const NOTHING_SET: Settings = { claudeWidth: null }
/** The file: the settings this app knows, each there or not, among whatever else a later app wrote. */
const Kept = z.looseObject(Settings.partial().shape)

export type SettingsStore = ReturnType<typeof openSettings>

/** The settings in the file at `path`. A file that is not there, or cannot be read as settings, is nothing set — said
 *  with `say`, and never an error: the book is opened whatever became of how the window was laid out. */
export function openSettings(path: string, say: (words: string) => void = console.error) {
  let kept: z.infer<typeof Kept> = {}
  try {
    kept = Kept.parse(JSON.parse(readFileSync(path, "utf8")))
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") say(`the settings at ${path} could not be read and are begun again: ${e instanceof Error ? e.message : String(e)}`)
  }
  const known = (): Settings => Settings.parse({ ...NOTHING_SET, ...Object.fromEntries(Object.keys(NOTHING_SET).filter((key) => key in kept).map((key) => [key, kept[key]])) })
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
