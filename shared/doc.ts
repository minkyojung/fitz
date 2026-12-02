// A document's plain text: what the book keeps beside it (segment.source_text, target_text), what search and the checks
// read, and what anchors and offsets count in. One rule, for the server and the page alike (docs/data-contract.md §2).
import type { Doc } from "./protocol.ts"

/** The text of a document: each paragraph's text nodes run together, the paragraphs joined by a line break. */
export const docText = (doc: Doc) => doc.content.map((p) => (p.content ?? []).map((n) => n.text).join("")).join("\n")
