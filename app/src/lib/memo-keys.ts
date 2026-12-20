// The keys that choose, in a memo being written, what it is about and whom it is for (memo-keys.test.ts): the model's
// keys (model-keys.ts) read as the memo's — ⌃⌘1, ⌃⌘2, ⌃⌘3 its kinds as offered, ⇧⌘/ external or internal, turned as
// the effort is. By where the key is: the same keys whatever the layout, and while Korean is being typed. Types only from
// elsewhere: Node runs the test without the page's import aliases.
import type { MemoKind } from "@shared/protocol.ts"

import { modelKey, type KeyPress } from "./model-keys.ts"

export type MemoKey = { kind: MemoKind } | { audience: "toggle" }

/** Which of a memo's keys this is, if one, `kinds` in the order they are offered. */
export function memoKey(press: KeyPress, kinds: readonly MemoKind[]): MemoKey | null {
  const key = modelKey(press)
  if (!key) return null
  if (key.kind === "effort") return { audience: "toggle" }
  const kind = kinds[key.index]
  return kind ? { kind } : null
}
