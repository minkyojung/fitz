// What left for the model: a line for each message the translator sent, each note of where they were that went with
// one (docs/assistant.md §13), and each answer a fitz tool gave Claude; and what left for the web: each search Claude
// made and each page it read, as Claude gave them (§14) —
// when, in which conversation, how many bytes, and their SHA-256. Not the words: those are in Claude Code's own file of
// the conversation, on this machine, and the hash says which of them went (docs/assistant.md §12).
import { createHash } from "node:crypto"
import { appendFileSync, mkdirSync } from "node:fs"
import { dirname } from "node:path"

export interface Sent {
  convId: string
  kind: "message" | "context" | "tool" | "web"
  /** For a tool's answer, or a use of the web: which tool, and the call. */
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
