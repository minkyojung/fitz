// A paragraph's own write: its source, its kind, whether it is checked against the scan, its translation and its status
// — one command for all of them (docs/data-contract.md §5). Apart from the command layer (commands.ts) so that a command
// made of others, a proposal accepted (proposals.ts), can run it as a step.
import { isDeepStrictEqual } from "node:util"

import { z } from "zod"

import { docText } from "../shared/doc.ts"
import { Doc, SEGMENT_KINDS, SEGMENT_STATUSES } from "../shared/protocol.ts"
import { RequestError } from "./book.ts"
import { type Command, segmentOut, sent, textDoc } from "./command-kit.ts"

const UpdateSegment = z.strictObject({
  id: z.int(),
  /** The source as plain text; `doc` wins when both are sent. */
  text: z.string().optional(),
  doc: Doc.optional(),
  kind: z.enum(SEGMENT_KINDS).optional(),
  verified: z.boolean().optional(),
  /** null takes the translation away. */
  targetDoc: Doc.nullable().optional(),
  status: z.enum(SEGMENT_STATUSES).optional(),
  /** The version the writer last saw. Not part of the logged command: redo must not depend on it. */
  expectVersion: z.int().optional(),
})

export const SEGMENTS: Record<string, Command> = {
  updateSegment(db, params) {
    const p = sent(UpdateSegment, "updateSegment", params)
    const cur = db.prepare("SELECT * FROM segment WHERE id = ?").get(p.id)
    if (!cur) throw new RequestError(404, `paragraph ${p.id} not found`)
    // the translator and Claude both write: neither overwrites what the other wrote unseen
    if (p.expectVersion !== undefined && p.expectVersion !== cur.version) throw new RequestError(409, `paragraph ${p.id} changed since it was read`)
    if (p.doc && p.doc.content.length !== 1) throw new RequestError(400, "updateSegment: the source must be a single paragraph")

    const curDoc = JSON.parse(String(cur.source_doc)) as Doc
    const curTarget = cur.target_doc === null ? null : (JSON.parse(String(cur.target_doc)) as Doc)
    // what is sent the same as what is there is kept as it is stored: the same text keeps its marks
    const nextDoc = p.doc !== undefined ? (isDeepStrictEqual(p.doc, curDoc) ? curDoc : p.doc) : p.text !== undefined && p.text !== cur.source_text ? textDoc(p.text) : curDoc
    if ((p.doc !== undefined || p.text !== undefined) && !docText(nextDoc).trim()) throw new RequestError(400, `updateSegment: a paragraph's source cannot be empty (merge it instead)`)
    const nextTarget = p.targetDoc === undefined || isDeepStrictEqual(p.targetDoc, curTarget) ? curTarget : p.targetDoc
    const nextTargetText = nextTarget ? docText(nextTarget) : null
    let nextStatus = p.status ?? String(cur.status)
    if (p.targetDoc !== undefined && p.status === undefined) {
      // a first translation moves untranslated → draft; clearing it moves back
      if (nextTargetText?.trim() && cur.status === "untranslated") nextStatus = "draft"
      if (!nextTargetText?.trim()) nextStatus = "untranslated"
    }
    const nextKind = p.kind ?? String(cur.kind)
    const nextVerified = p.verified ?? cur.verified === 1

    const unchanged = nextDoc === curDoc && nextTarget === curTarget && nextStatus === cur.status && nextKind === cur.kind && nextVerified === (cur.verified === 1)
    if (unchanged) return { result: segmentOut(db, p.id), unchanged: true }

    // the translation that is replaced is kept, with the version the paragraph had with it — "none" too, where a first
    // translation is written: a version then finds the translation of its time (docs/records.md §3.4)
    if (nextTarget !== curTarget) db.prepare("INSERT INTO segment_version(segment_id, target_doc, version) VALUES (?, ?, ?)").run(p.id, cur.target_doc as string | null, Number(cur.version))
    // one UPDATE: the trigger gives the paragraph its new version (data contract §3)
    db.prepare(
      `UPDATE segment SET source_text = ?, source_doc = ?, kind = ?, verified = ?, target_doc = ?, target_text = ?, status = ?,
                          updated_at = datetime('now') WHERE id = ?`,
    ).run(
      docText(nextDoc), nextDoc === curDoc ? String(cur.source_doc) : JSON.stringify(nextDoc), nextKind, nextVerified ? 1 : 0,
      // no translation is NULL, never the text "null": the chapter's count of translated paragraphs reads it
      nextTarget === curTarget ? (cur.target_doc as string | null) : nextTarget === null ? null : JSON.stringify(nextTarget), nextTargetText, nextStatus, p.id,
    )
    return {
      result: segmentOut(db, p.id),
      forward: { id: p.id, doc: nextDoc, text: docText(nextDoc), kind: nextKind, verified: nextVerified, targetDoc: nextTarget, status: nextStatus },
      inverse: {
        name: "updateSegment",
        params: { id: p.id, doc: curDoc, text: cur.source_text, kind: cur.kind, verified: cur.verified === 1, targetDoc: curTarget, status: cur.status },
      },
      segmentIds: [p.id],
    }
  },
}
