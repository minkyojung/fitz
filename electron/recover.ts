// When the book cannot be opened: say why, and offer to put a copy of it back — until one opens, or the person quits.
// The asking is the caller's (dialogs in the app, answers in the tests).

export async function recover<Running>(why: string, { ask, choose, startOn }: {
  /** Say why the book cannot be opened; the person quits or asks to put a copy back. */
  ask: (why: string) => Promise<"quit" | "restore">
  /** The copy the person picks, or null if they pick none. */
  choose: () => Promise<string | null>
  /** Start on the copy put back; throws, saying why, if it cannot be. */
  startOn: (from: string) => Promise<Running>
}): Promise<Running | null> {
  for (;;) {
    if ((await ask(why)) === "quit") return null
    const from = await choose()
    if (!from) continue
    try {
      return await startOn(from)
    } catch (e) {
      why = e instanceof Error ? e.message : String(e)
    }
  }
}
