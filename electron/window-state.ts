// The window as it was left — where it was, how large, maximized or full screen — and the theme chosen for it: the
// shell's own, kept between launches in a file of its own beside the page's settings (server/settings.ts). The shell
// makes the window before the page can say anything, so these are not the page's to keep (docs/view-state.md §3.2).
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname } from "node:path"

import { z } from "zod"

const Rect = z.strictObject({ x: z.int(), y: z.int(), width: z.int().min(1), height: z.int().min(1) })
export type Rect = z.infer<typeof Rect>

export const THEMES = ["system", "light", "dark"] as const
export type Theme = (typeof THEMES)[number]

export const WindowState = z.strictObject({
  /** Where it was and how large, as it was before it was maximized or made full screen. */
  bounds: Rect.nullable(),
  maximized: z.boolean(),
  fullScreen: z.boolean(),
  /** The theme chosen in View ▸ Appearance: the Mac's own, or one of them always. */
  theme: z.enum(THEMES),
})
export type WindowState = z.infer<typeof WindowState>

const FIRST_LAUNCH: WindowState = { bounds: null, maximized: false, fullScreen: false, theme: "system" }
const KEYS = Object.keys(WindowState.shape) as (keyof WindowState)[]

/** The state in the file at `path`. A file that is not there, or cannot be read, is a first launch; a value in it that
 *  cannot be read is that one as on a first launch. Either is said with `say`, and never an error: the window opens. */
export function openWindowState(path: string, say: (words: string) => void = console.error) {
  let kept: Record<string, unknown> = {}
  try {
    const read: unknown = JSON.parse(readFileSync(path, "utf8"))
    if (typeof read !== "object" || read === null || Array.isArray(read)) throw new Error("it is not an object")
    const file = read as Record<string, unknown>
    const unread = KEYS.filter((key) => key in file && !WindowState.shape[key].safeParse(file[key]).success)
    kept = Object.fromEntries(Object.entries(file).filter(([key]) => !(unread as string[]).includes(key)))
    if (unread.length > 0) say(`the window's state at ${path} held ${unread.join(", ")} as this app cannot read them: they are as on a first launch`)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== "ENOENT") say(`the window's state at ${path} could not be read, and is as on a first launch: ${e instanceof Error ? e.message : String(e)}`)
  }
  const known = (): WindowState => WindowState.parse({ ...FIRST_LAUNCH, ...Object.fromEntries(KEYS.filter((key) => key in kept).map((key) => [key, kept[key]])) })
  return {
    get: known,
    /** Keep these; what is not named stays as it was. Written under a name of its own first, then renamed. */
    save(some: Partial<WindowState>): void {
      const next = { ...kept, ...some }
      mkdirSync(dirname(path), { recursive: true })
      writeFileSync(`${path}.partial`, JSON.stringify(next, null, 2))
      renameSync(`${path}.partial`, path)
      kept = next
    },
  }
}

/** How much of the window's top must be on a screen for it to be seen there, and moved by. */
const SEEN = { width: 100, height: 20 }
/** The window's top: where it is moved by. */
const TOP = 40

/** Where the window opens, given where it was left and the work areas of the screens there are now: where it was, made
 *  to fit its screen and never smaller than `least` — or null, to open as on a first launch, when it was left nowhere,
 *  or where no screen shows enough of its top (a screen unplugged since). */
export function placeWindow(left: Rect | null, screens: Rect[], least: { width: number; height: number }): Rect | null {
  if (!left) return null
  const overlap = (screen: Rect) => {
    const width = Math.min(left.x + left.width, screen.x + screen.width) - Math.max(left.x, screen.x)
    const height = Math.min(left.y + TOP, screen.y + screen.height) - Math.max(left.y, screen.y)
    return width >= SEEN.width && height >= SEEN.height ? width * height : 0
  }
  const screen = screens.map((s) => ({ s, seen: overlap(s) })).filter((o) => o.seen > 0).sort((a, b) => b.seen - a.seen)[0]?.s
  if (!screen) return null
  const width = Math.max(least.width, Math.min(left.width, screen.width))
  const height = Math.max(least.height, Math.min(left.height, screen.height))
  // made smaller to fit, it is kept on its screen
  const x = Math.max(screen.x, Math.min(left.x, screen.x + screen.width - width))
  const y = Math.max(screen.y, Math.min(left.y, screen.y + screen.height - height))
  return { x, y, width, height }
}
