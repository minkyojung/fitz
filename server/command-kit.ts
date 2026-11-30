// What the commands that write to a book share (commands.ts, structure.ts).
import type { DatabaseSync } from "node:sqlite"
import { isDeepStrictEqual } from "node:util"

import { z } from "zod"

import type { Doc } from "../shared/protocol.ts"
import { RequestError, readSegments } from "./book.ts"

/** What a command did: its result, itself as logged (replayable as it is), its inverse, the paragraphs it touched.
 *  Or, when it found nothing to change, only its result. */
export type Done =
  | { result: unknown; forward: unknown; inverse: { name: string; params: unknown }; segmentIds: number[] }
  | { result: unknown; unchanged: true }
export type Command = (db: DatabaseSync, params: unknown) => Done
export type Row = Record<string, unknown>

/** What was sent, as the command expects it, or a 400 saying what is wrong with it. */
export const sent = <S extends z.ZodType>(schema: S, name: string, params: unknown): z.infer<S> => {
  const parsed = schema.safeParse(params)
  if (!parsed.success) throw new RequestError(400, `${name}: ${z.prettifyError(parsed.error)}`)
  return parsed.data
}

/** The paragraph as the page is given it. */
export const segmentOut = (db: DatabaseSync, id: number) => readSegments(db, "one", id)[0]!

/** The paragraph's row, or a 404. */
export const getSegment = (db: DatabaseSync, id: number): Row => {
  const row = db.prepare("SELECT * FROM segment WHERE id = ?").get(id)
  if (!row) throw new RequestError(404, `paragraph ${id} not found`)
  return row
}

/** The translator and Claude both write: neither changes what the other wrote unseen. */
export const checkVersion = (row: Row, expectVersion: number | undefined) => {
  if (expectVersion !== undefined && expectVersion !== row.version) throw new RequestError(409, `paragraph ${row.id} changed since it was read`)
}

/** Plain text of a document: text nodes joined, paragraphs joined by a newline. */
export const docText = (doc: Doc) => doc.content.map((p) => (p.content ?? []).map((n) => n.text).join("")).join("\n")
export const textDoc = (text: string): Doc => ({ type: "doc", content: [{ type: "paragraph", content: text ? [{ type: "text", text }] : [] }] })

type TextNode = { type: "text"; text: string; marks?: { type: string }[] }

/** A document with a range of its text (offsets into docText) replaced, the rest as it was. The range is within one
 *  block. The new words take the marks of the first they replace. Pieces left empty go, and pieces left side by side
 *  with the same marks become one, as the editor keeps them: otherwise loading the paragraph would look like a change. */
export function replaceRange(doc: Doc, from: number, to: number, text: string): Doc {
  let start = 0
  let replaced = false
  const content = doc.content.map((block) => {
    const nodes = (block.content ?? []) as TextNode[]
    const blockStart = start
    const blockEnd = blockStart + nodes.reduce((length, node) => length + node.text.length, 0)
    start = blockEnd + 1 // the break between blocks
    if (from < blockStart || to > blockEnd) return block
    replaced = true
    const out: TextNode[] = []
    let at = blockStart
    let placed = false
    for (const node of nodes) {
      const nodeStart = at
      const nodeEnd = (at += node.text.length)
      let kept = node.text
      if (nodeEnd > from && nodeStart < to) {
        kept = node.text.slice(0, Math.max(0, from - nodeStart)) + (placed ? "" : text) + node.text.slice(to - nodeStart)
        placed = true
      }
      if (!kept) continue
      const last = out.at(-1)
      if (last && isDeepStrictEqual(last.marks, node.marks)) out[out.length - 1] = { ...last, text: last.text + kept }
      else out.push({ ...node, text: kept })
    }
    return { ...block, content: out }
  })
  if (!replaced) throw new RequestError(400, "the words to replace run across two blocks")
  return { ...doc, content }
}
