// How much a book holds of each record of the work on it (docs/training-data.md §1): counts only, never a word of the
// book. The book is opened read-only. What a book is too old to have (no such table or column) is counted as null.
//
//   node scripts/edit-stats.ts <book.db>
import { existsSync } from "node:fs"
import { DatabaseSync } from "node:sqlite"

import { docText } from "../shared/doc.ts"
import { SEGMENT_STATUSES, type Doc } from "../shared/protocol.ts"

type Actor = "translator" | "agent"
type ByActor = Record<Actor, { standing: number; undone: number }>

const MEMO_KINDS = ["meaning", "fact", "wording"] as const
const SUGGESTION_STATUSES = ["open", "accepted", "dismissed", "commented"] as const

/** What `read` gives, or null when the book has no such table or column: one made before it was added. */
function orNull<T>(read: () => T): T | null {
  try {
    return read()
  } catch (e) {
    if (e instanceof Error && /no such (table|column)/.test(e.message)) return null
    throw e
  }
}

/** Logged changes that leave every paragraph's words of translation as they were: in this app (server/commands.ts and
 *  the commands it gathers) and in the prototype's log (its server/commands.mjs). A split's tail and an inserted
 *  paragraph start with none. Any other change but updateSegment on a paragraph leaves its origin unknown. */
const KEEP_WORDS = new Set([
  "splitSegment", "insertSegment",
  "addNote", "setNote", "deleteNote", "setNoteAnchor",
  "addMemo", "setMemo", "deleteMemo",
  "setGlossaryTerm", "removeGlossaryWord",
  // the prototype's only: the glossary, relations, comments, and find & replace in the source
  "addGlossaryWord", "addRelation", "removeRelation", "addComment", "setComment", "deleteComment", "restoreComments", "setDocs",
])

/** A change standing in the log, as one paragraph saw it. `words`: an updateSegment's translation before and after
 *  ("" for none); null when the log does not say. */
interface Logged {
  name: string
  actor: Actor
  words?: { before: string; after: string } | null
}

type Origin = "agent" | "agentChanged" | "translator" | "beforeLog" | "notDerivable"

/** The words of the translation a logged updateSegment names ("" for none); null when it names none. */
const wordsOf = (params: Record<string, unknown>): string | null =>
  !("targetDoc" in params) ? null : params.targetDoc === null ? "" : docText(params.targetDoc as Doc)

/** Who began the words a paragraph's translation has now (`now`), from its changes standing in the log, oldest first:
 *  the writer of the last change onto an empty translation. Only when the log joins up — each change starts from the
 *  words the one before left, the last leaves the words there now — and nothing else touched the words. */
function originOf(logged: Logged[], now: string): Origin {
  const changes: Logged[] = []
  let at: string | null = null
  let start = -1
  for (const change of logged) {
    if (change.name !== "updateSegment") {
      if (KEEP_WORDS.has(change.name)) continue
      return "notDerivable"
    }
    if (!change.words) return "notDerivable"
    const { before, after } = change.words
    if (before === after) continue
    // a change the log does not hold came between
    if (at !== null && before !== at) return "notDerivable"
    at = after
    if (!before.trim() && after.trim()) start = changes.length
    changes.push(change)
  }
  if (at !== null && at !== now) return "notDerivable"
  // the words were there before the first change the log holds
  if (start === -1) return "beforeLog"
  if (changes[start]!.actor === "translator") return "translator"
  return changes.slice(start + 1).some((change) => change.actor === "translator") ? "agentChanged" : "agent"
}

function translationOrigin(db: DatabaseSync) {
  const bySegment = new Map<number, Logged[]>()
  const rows = db.prepare(
    `SELECT name, actor, segment_ids,
            CASE WHEN name = 'updateSegment' THEN params END AS params,
            CASE WHEN name = 'updateSegment' THEN inverse_params END AS inverse_params
     FROM ops WHERE undone = 0 ORDER BY id`,
  ).all()
  for (const row of rows) {
    const logged: Logged = { name: String(row.name), actor: row.actor === "agent" ? "agent" : "translator" }
    if (logged.name === "updateSegment") {
      const before = wordsOf(JSON.parse(String(row.inverse_params)) as Record<string, unknown>)
      const after = wordsOf(JSON.parse(String(row.params)) as Record<string, unknown>)
      logged.words = before === null || after === null ? null : { before, after }
    }
    for (const id of JSON.parse(String(row.segment_ids)) as number[]) {
      const list = bySegment.get(id)
      if (list) list.push(logged)
      else bySegment.set(id, [logged])
    }
  }
  const counts = { paragraphs: 0, firstByAgent: 0, firstByAgentChangedByTranslator: 0, firstByTranslator: 0, beforeLog: 0, notDerivable: 0 }
  for (const s of db.prepare("SELECT id, target_text FROM segment WHERE target_text IS NOT NULL").all()) {
    // paragraphs with words in their translation (an empty block is none)
    if (!String(s.target_text).trim()) continue
    counts.paragraphs++
    const origin = originOf(bySegment.get(Number(s.id)) ?? [], String(s.target_text))
    if (origin === "agent" || origin === "agentChanged") counts.firstByAgent++
    if (origin === "agentChanged") counts.firstByAgentChangedByTranslator++
    if (origin === "translator") counts.firstByTranslator++
    if (origin === "beforeLog") counts.beforeLog++
    if (origin === "notDerivable") counts.notDerivable++
  }
  return counts
}

/** What the book at `path` holds, as counts. Opens it read-only, and closes it. */
export function editStats(path: string) {
  if (!existsSync(path)) throw new Error(`no book database at ${path}`)
  const db = new DatabaseSync(path, { readOnly: true })
  try {
    const one = (sql: string) => db.prepare(sql).get() ?? {}
    const n = (value: unknown) => Number(value ?? 0)
    const sums = (values: readonly string[], column: string) => values.map((v) => `coalesce(sum(${column} = '${v}'), 0) AS "${v}"`).join(", ")

    const undoFloor = orNull(() => {
      const value = db.prepare("SELECT value FROM meta WHERE key = 'undo_floor'").get()?.value
      return value === undefined || value === null ? null : Number(value)
    })

    const ops = orNull(() => {
      const none = (): ByActor => ({ translator: { standing: 0, undone: 0 }, agent: { standing: 0, undone: 0 } })
      const byActor = none()
      const byName: Record<string, ByActor> = {}
      for (const g of db.prepare("SELECT name, actor, undone, count(*) AS n FROM ops GROUP BY name, actor, undone ORDER BY name").all()) {
        const actor: Actor = g.actor === "agent" ? "agent" : "translator"
        const state = g.undone === 1 ? "undone" : "standing"
        const named = (byName[String(g.name)] ??= none())
        named[actor][state] += n(g.n)
        byActor[actor][state] += n(g.n)
      }
      const r = one("SELECT count(*) AS total, coalesce(sum(actor = 'agent' AND tool_use_id IS NOT NULL), 0) AS tool FROM ops")
      return {
        total: n(r.total),
        byActor,
        byName,
        agentWithToolUseId: n(r.tool),
        undoFloor,
        atOrBelowUndoFloor: undoFloor === null ? null : n(db.prepare("SELECT count(*) AS n FROM ops WHERE id <= ?").get(undoFloor)?.n),
      }
    })

    return {
      bookVersion: n(one("PRAGMA user_version").user_version),
      paragraphs: orNull(() => {
        const r = one(`SELECT count(*) AS total, coalesce(sum(target_doc IS NOT NULL), 0) AS translated, ${sums(SEGMENT_STATUSES, "status")} FROM segment`)
        return { total: n(r.total), translated: n(r.translated), byStatus: Object.fromEntries(SEGMENT_STATUSES.map((s) => [s, n(r[s])])) }
      }),
      ops,
      translationOrigin: orNull(() => translationOrigin(db)),
      segmentVersions: orNull(() => {
        const r = one("SELECT count(*) AS n, count(DISTINCT segment_id) AS paragraphs FROM segment_version WHERE target_doc IS NOT NULL")
        return { rows: n(r.n), paragraphs: n(r.paragraphs) }
      }),
      notes: orNull(() =>
        Object.fromEntries(["author", "translator"].map((kind) => {
          const r = db.prepare(
            `SELECT count(*) AS total, coalesce(sum(tgt_exact IS NOT NULL), 0) AS placed,
                    coalesce(sum(trim(coalesce(body_target, '')) <> ''), 0) AS translated
             FROM note WHERE kind = ?`,
          ).get(kind) ?? {}
          return [kind, { total: n(r.total), placed: n(r.placed), unplaced: n(r.total) - n(r.placed), translated: n(r.translated) }]
        })),
      ),
      memos: orNull(() => {
        // a memo is a comment that answers none (server/book.ts lists them so); the prototype's replies are apart
        const top = "FROM comment WHERE parent_id IS NULL"
        const r = one(`SELECT count(*) AS total, coalesce(sum(resolved = 1), 0) AS done ${top}`)
        const external = orNull(() => n(one(`SELECT coalesce(sum(external = 1), 0) AS n ${top}`).n))
        return {
          total: n(r.total),
          replies: n(one("SELECT count(*) AS n FROM comment WHERE parent_id IS NOT NULL").n),
          byKind: orNull(() => {
            const k = one(`SELECT ${sums(MEMO_KINDS, "kind")}, coalesce(sum(kind IS NULL), 0) AS "none" ${top}`)
            return { ...Object.fromEntries(MEMO_KINDS.map((kind) => [kind, n(k[kind])])), none: n(k.none) }
          }),
          done: n(r.done),
          todo: n(r.total) - n(r.done),
          external,
          internal: external === null ? null : n(r.total) - external,
        }
      }),
      glossary: orNull(() => {
        const r = one("SELECT count(*) AS total, coalesce(sum(trim(translation) <> ''), 0) AS decided FROM glossary")
        return { total: n(r.total), decided: n(r.decided), undecided: n(r.total) - n(r.decided) }
      }),
      suggestions: orNull(() => {
        const r = one(`SELECT count(*) AS total, ${sums(SUGGESTION_STATUSES, "status")} FROM agent_suggestion`)
        return { total: n(r.total), byStatus: Object.fromEntries(SUGGESTION_STATUSES.map((s) => [s, n(r[s])])) }
      }),
    }
  } finally {
    db.close()
  }
}

if (import.meta.main) {
  const [path, ...rest] = process.argv.slice(2)
  if (!path || rest.length) {
    console.error("usage: node scripts/edit-stats.ts <book.db>")
    process.exit(2)
  }
  console.log(JSON.stringify(editStats(path), null, 2))
}
