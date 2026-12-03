// What left for the model: a line for each message the translator sent and each answer a fitz tool gave Claude —
// when, in which conversation, how many bytes, and their SHA-256. Not the words: those are in Claude Code's own file of
// the conversation, on this machine, and the hash says which of them went (docs/assistant.md, the AI's way out).
import { createHash } from "node:crypto"
import { appendFileSync, mkdirSync } from "node:fs"
import { dirname } from "node:path"

export interface Sent {
  convId: string
  kind: "message" | "tool"
  /** For a tool's answer: which tool, and the call it answered. */
  tool?: string
  toolUseId?: string
  /** What went, exactly as it went. */
  text: string
}

/** Record what is sent, in the JSON Lines file at `path`. Throws when it cannot: what is not recorded must not go. */
export function egressLog(path: string): (sent: Sent) => void {
  return ({ text, ...what }) => {
    mkdirSync(dirname(path), { recursive: true })
    appendFileSync(path, JSON.stringify({ at: new Date().toISOString(), ...what, bytes: Buffer.byteLength(text), sha256: createHash("sha256").update(text).digest("hex") }) + "\n")
  }
}
