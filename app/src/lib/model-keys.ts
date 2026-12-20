// The keys that choose Claude's model and effort (model-keys.test.ts): ⌃⌘1, ⌃⌘2… the models as offered, in order;
// ⇧⌘/ the model's next effort, round again after its highest. By where the key is (KeyboardEvent.code), not what it
// types: the same keys whatever the layout, and while Korean is being typed. Types only from elsewhere: Node runs the
// test without the page's import aliases.
import type { Effort } from "@shared/live-protocol.ts"

/** The parts of a key press read here. */
export interface KeyPress {
  code: string
  metaKey: boolean
  ctrlKey: boolean
  shiftKey: boolean
  altKey: boolean
}

export type ModelKey = { kind: "model"; index: number } | { kind: "effort" }

/** Which of the model's keys this is, if one: ⌃⌘ and a digit from 1 to 9 (the n-th model), or ⇧⌘/ (the next effort). */
export function modelKey({ code, metaKey, ctrlKey, shiftKey, altKey }: KeyPress): ModelKey | null {
  if (!metaKey || altKey) return null
  const digit = /^Digit([1-9])$/.exec(code)
  if (ctrlKey && !shiftKey && digit) return { kind: "model", index: Number(digit[1]) - 1 }
  if (shiftKey && !ctrlKey && code === "Slash") return { kind: "effort" }
  return null
}

/** The effort after this one, of those the model can run at, lowest first: round to the lowest after the highest. One
 *  the model cannot run at goes to its lowest. */
export function nextEffort(efforts: readonly Effort[], current: Effort): Effort {
  if (!efforts.length) return current
  const at = efforts.indexOf(current)
  return efforts[(at + 1) % efforts.length]!
}
