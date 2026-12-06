// The window's theme, as the server knows it (docs/settings.md §2.1). The shell keeps and applies it — it must, to draw
// the window in it before the page can say anything — and tells the server what it is as it starts it and whenever it
// changes. A page that wants another asks the server, which asks the shell; the shell says back what it changed to,
// and every page hears that. Nothing is changed here on the page's word alone: what the shell says is the theme.
import type { Theme } from "../shared/protocol.ts"
import { RequestError } from "./book.ts"

export type Appearance = ReturnType<typeof openAppearance>

/** `shell`: the theme the shell started the server with, and how to ask it for another; null when the server runs
 *  without a shell (`pnpm run server`), which no theme can be chosen in. */
export function openAppearance(shell: { theme: Theme; ask: (theme: Theme) => void } | null) {
  let theme = shell?.theme ?? null
  const watchers = new Set<(theme: Theme) => void>()
  return {
    /** The theme now; null with no shell. */
    get: (): Theme | null => theme,
    /** Ask the shell for this theme. Refused with no shell to ask. */
    choose(next: Theme): void {
      if (!shell) throw new RequestError(409, "the theme is chosen in fitz's app; here the Mac's own is followed")
      shell.ask(next)
    },
    /** The shell says the theme is now this. */
    changed(next: Theme): void {
      theme = next
      for (const watcher of watchers) watcher(next)
    },
    /** Hear each change the shell says; returns what stops it. */
    watch(watcher: (theme: Theme) => void): () => void {
      watchers.add(watcher)
      return () => watchers.delete(watcher)
    },
  }
}
