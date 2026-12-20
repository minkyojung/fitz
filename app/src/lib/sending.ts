// What the translator sent and Claude Code has not yet said back (sending.test.ts): shown at once, until it is the
// conversation's — known by the uuid the page sent it under, which Claude Code says it back under. Types only from
// elsewhere: Node runs the test without the page's import aliases.
import type { Conversation } from "@shared/fold.ts"

/** What the translator sent, under the uuid the page made for it. */
export interface Sending {
  uuid: string
  text: string
}

/** The uuid of what the translator said, when this message is Claude Code saying it back. */
export function saidBack(message: unknown): string | null {
  if (typeof message !== "object" || message === null) return null
  const { type, uuid } = message as { type?: unknown; uuid?: unknown }
  return type === "user" && typeof uuid === "string" ? uuid : null
}

/** What is still being sent, once this message has come. */
export const afterMessage = (sending: readonly Sending[], message: unknown): Sending[] => {
  const back = saidBack(message)
  return sending.filter((sent) => sent.uuid !== back)
}

/** What is still being sent, once the conversation as it stands has come: what it holds is no longer. */
export const afterSnapshot = (sending: readonly Sending[], state: Pick<Conversation, "items">): Sending[] => {
  const said = new Set(state.items.flatMap((item) => (item.type === "user" ? [item.uuid] : [])))
  return sending.filter((sent) => !said.has(sent.uuid))
}
