// The commands on the glossary: a term's agreed Korean form, set (added or changed) and taken away. Names and log
// shapes are the prototype's. A term is known by its text, as relations know it; its id is nobody's business.
import type { DatabaseSync } from "node:sqlite"
import { isDeepStrictEqual } from "node:util"

import { z } from "zod"

import { acceptedForms } from "../shared/glossary-rule.ts"
import { GLOSSARY_KINDS } from "../shared/protocol.ts"
import { RequestError } from "./book.ts"
import { type Command, type Row, sent } from "./command-kit.ts"

/** One line of text, without the space around it. */
const Line = z.string().trim().max(200).regex(/^[^\r\n]*$/, "one line")
const Aliases = z.string().max(1000).regex(/^[^\r\n]*$/, "one line")
const Kind = z.enum(GLOSSARY_KINDS)
/** What the writer last saw of the term (null, when it is set: no such term). Not part of the logged command: redo must not depend
 *  on it. */
const Was = z.strictObject({ translation: z.string(), aliases: z.string(), kind: Kind })

const SetGlossaryTerm = z.strictObject({
  bookId: z.int(),
  term: Line.min(1),
  /** The agreed form; empty while it is not decided. */
  translation: Line.default(""),
  /** Other accepted forms, separated by commas. */
  aliases: Aliases.nullable().default(""),
  kind: Kind.default("other"),
  /** Only as an inverse, to bring a term back with the memo it had. */
  memo: z.string().optional(),
  was: Was.nullable().optional(),
})
const RemoveGlossaryWord = z.strictObject({ bookId: z.int(), term: Line.min(1), was: Was.optional() })

const rowOf = (db: DatabaseSync, bookId: number, term: string) => db.prepare("SELECT * FROM glossary WHERE book_id = ? AND term = ?").get(bookId, term)
/** Aliases as they are kept: each without the space around it, once. */
const tidy = (aliases: string | null) => [...new Set(acceptedForms({ term: "", translation: "", aliases }))].join(", ")
const entryOf = (row: Row) => ({ translation: String(row.translation), aliases: tidy(row.aliases === null ? null : String(row.aliases)), kind: String(row.kind) })

/** Refuse (409) a writer that says what it saw, if that is not what is there. */
function checkWas(term: string, cur: Row | undefined, was: z.infer<typeof Was> | null | undefined) {
  if (was === undefined) return
  if (was === null && cur) throw new RequestError(409, `“${term}” is in the glossary already`)
  if (was !== null && !cur) throw new RequestError(409, `“${term}” is not in the glossary any more`)
  if (was !== null && cur && !isDeepStrictEqual(entryOf(cur), { ...was, aliases: tidy(was.aliases) })) throw new RequestError(409, `“${term}” changed since it was read`)
}

/** The inverse that puts a term back as it is now. */
const asItIs = (cur: Row) => ({
  name: "setGlossaryTerm",
  params: { bookId: cur.book_id, term: cur.term, translation: cur.translation, aliases: cur.aliases, kind: cur.kind, ...(cur.memo !== null && { memo: cur.memo }) },
})

export const GLOSSARY: Record<string, Command> = {
  setGlossaryTerm(db, params) {
    const p = sent(SetGlossaryTerm, "setGlossaryTerm", params)
    const { bookId, term, translation, kind } = p
    if (!db.prepare("SELECT 1 FROM book WHERE id = ?").get(bookId)) throw new RequestError(404, `book ${bookId} not found`)
    const cur = rowOf(db, bookId, term)
    checkWas(term, cur, p.was)
    // as an inverse it puts back what was there, untidied
    const aliases = p.aliases === null ? null : tidy(p.aliases)
    const result = { term, translation, aliases: aliases ?? "", kind }
    if (cur) {
      if (isDeepStrictEqual(entryOf(cur), { translation, aliases: aliases ?? "", kind })) return { result, unchanged: true }
      db.prepare("UPDATE glossary SET translation = ?, aliases = ?, kind = ? WHERE id = ?").run(translation, aliases, kind, Number(cur.id))
    } else {
      // (compared here: SQLite's lower() knows only English letters)
      const same = db.prepare("SELECT term FROM glossary WHERE book_id = ?").all(bookId).find((row) => String(row.term).toLowerCase() === term.toLowerCase())
      if (same) throw new RequestError(409, `“${term}” is in the glossary as “${String(same.term)}”`)
      db.prepare("INSERT INTO glossary(book_id, term, translation, aliases, kind, memo) VALUES (?, ?, ?, ?, ?, ?)").run(bookId, term, translation, aliases, kind, p.memo ?? null)
    }
    return {
      result,
      forward: { bookId, term, translation, aliases, kind },
      inverse: cur ? asItIs(cur) : { name: "removeGlossaryWord", params: { bookId, term } },
      segmentIds: [],
    }
  },

  removeGlossaryWord(db, params) {
    const { bookId, term, was } = sent(RemoveGlossaryWord, "removeGlossaryWord", params)
    const cur = rowOf(db, bookId, term)
    checkWas(term, cur, was)
    if (!cur) throw new RequestError(404, `“${term}” is not in the glossary`)
    const relations = Number(db.prepare("SELECT count(*) n FROM relation WHERE book_id = ? AND (from_term = ? OR to_term = ?)").get(bookId, term, term)?.n)
    if (relations) throw new RequestError(409, `“${term}” is in ${relations === 1 ? "a relation" : `${relations} relations`}, and cannot be taken out of the glossary`)
    if (cur.entry_id !== null) throw new RequestError(409, `“${term}” names entry ${Number(cur.entry_id)} of the wiki, and cannot be taken out of the glossary`)
    db.prepare("DELETE FROM glossary WHERE id = ?").run(Number(cur.id))
    return { result: null, forward: { bookId, term }, inverse: asItIs(cur), segmentIds: [] }
  },
}
