// What Claude can do with the book: the fitz tools, served to Claude Code from inside this process (an SDK MCP server).
// Reads go through the reader, writes through the command layer — there is no other way in (docs/assistant.md §1).
// Only text leaves: nothing here returns a page image, the PDF's path, or where a paragraph lies on the scan.
import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk"
import { z } from "zod"

import { acceptedForms } from "../../shared/glossary-rule.ts"
import type { WritePreview, WriteToolName } from "../../shared/live-protocol.ts"
import { GLOSSARY_KINDS, SEGMENT_KINDS, SEGMENT_STATUSES, type Doc, type Segment } from "../../shared/protocol.ts"
import { FACT_TAGS, FactDate, FoundEvidence } from "../../shared/wiki.ts"
import type { Library } from "../answer.ts"
import { RequestError, type BookReader } from "../book.ts"
import { docText } from "../../shared/doc.ts"
import { replaceRange } from "../command-kit.ts"

/** Characters of source and translation one read may return. A tool result past Claude Code's own limit (25k tokens)
 *  is moved to a file Claude cannot open here, so a long read stops and says how to go on. */
export const READ_BUDGET = 20_000

export const READ_TOOL_NAMES = ["book", "read", "glossary", "search"] as const
/** The names as Claude Code knows them. */
export const READ_TOOLS = READ_TOOL_NAMES.map((name) => `mcp__fitz__${name}`)
/** What Claude puts in the wiki's inbox: not into the book, nor into the wiki, which take only what the translator takes
 *  (docs/wiki-inbox.md). So it is not put to the translator as a write is. */
export const INBOX_TOOL_NAMES = ["add_finding"] as const
export const INBOX_TOOLS = INBOX_TOOL_NAMES.map((name) => `mcp__fitz__${name}`)

export function bookOverview(book: BookReader) {
  const { title, author } = book.getBook()
  return {
    title,
    author,
    chapters: book.listChapters().map((c) => ({ id: c.id, idx: c.idx, title: c.title, startPage: c.startPage, paragraphs: c.segmentCount, translated: c.translatedCount })),
  }
}

export interface ReadArgs {
  ids?: number[]
  chapterId?: number
  around?: number
  from?: number
}

/** Paragraphs: exactly one of `ids` / `chapterId`. `around` widens a single id to its neighbours in the chapter;
 *  `from` continues a chapter at that idx. Stops at READ_BUDGET and returns `next`, the arguments that go on. */
export function readParagraphs(book: BookReader, { ids, chapterId, around, from }: ReadArgs) {
  if ((ids === undefined) === (chapterId === undefined)) throw new RequestError(400, "give either ids or chapterId")
  if (around !== undefined && ids?.length !== 1) throw new RequestError(400, "around needs exactly one id")
  if (from !== undefined && chapterId === undefined) throw new RequestError(400, "from goes with chapterId")
  let rows
  if (chapterId !== undefined) {
    rows = book.listSegments(chapterId).filter((s) => s.idx >= (from ?? 0))
  } else {
    rows = book.getSegments(ids!)
    if (around !== undefined) {
      const centre = rows[0]!
      rows = book.listSegments(centre.chapterId).filter((s) => Math.abs(s.idx - centre.idx) <= around)
    }
  }
  // their notes, where they have some: an author's in English with its translation, a translator's; and where each is
  // placed in the translation. And the translator's notes for readers still waiting in the wiki's inbox: the words of the
  // source they are on, and their line — what Claude may look up, and name as what it looked up for
  const notes = new Map<number, { id: number; kind: string; source: string | null; body: string | null; placedAt: string | null }[]>()
  const forReaders = new Map<number, { id: number; words: string; line: string }[]>()
  for (const chapter of new Set(rows.map((s) => s.chapterId))) {
    for (const n of book.listNotes(chapter))
      notes.set(n.segmentId, [...(notes.get(n.segmentId) ?? []), { id: n.id, kind: n.kind, source: n.kind === "author" ? n.bodySource : null, body: n.body, placedAt: n.targetAnchor?.exact ?? null }])
    for (const item of book.inbox(chapter))
      if (item.kind === "note" && item.state === "open" && item.segmentId !== null)
        forReaders.set(item.segmentId, [...(forReaders.get(item.segmentId) ?? []), { id: item.id, words: item.anchor.exact, line: item.body }])
  }
  const segments = []
  let used = 0
  for (const [i, s] of rows.entries()) {
    const its = notes.get(s.id) ?? []
    const size = s.sourceText.length + (s.targetText?.length ?? 0) + its.reduce((n, note) => n + (note.source?.length ?? 0) + (note.body?.length ?? 0), 0)
    if (segments.length && used + size > READ_BUDGET) {
      const rest = rows.slice(i)
      return { segments, next: chapterId !== undefined ? { chapterId, from: rest[0]!.idx } : { ids: rest.map((r) => r.id) } }
    }
    // the text and what a write must know of it; "" for no translation yet
    const asked = forReaders.get(s.id) ?? []
    segments.push({ id: s.id, chapterId: s.chapterId, idx: s.idx, kind: s.kind, pageStart: s.pageStart, pageEnd: s.pageEnd, status: s.status, version: s.version, sourceText: s.sourceText, targetText: s.targetText ?? "", ...(its.length && { notes: its }), ...(asked.length && { forReaders: asked }) })
    used += size
  }
  return { segments }
}

/** The glossary: each term with its agreed Korean form ("" when not decided yet) and the other accepted forms. */
export function glossaryEntries(book: BookReader) {
  return {
    entries: book.listGlossary().map((entry) => ({
      term: entry.term,
      translation: entry.translation.trim(),
      // the accepted forms but the agreed one: the aliases, read as the checks read them
      aliases: acceptedForms({ ...entry, translation: "" }),
      kind: entry.kind,
    })),
  }
}

/** The most paragraphs one search gives: a common word is in most of the book, and a result past Claude Code's limit
 *  is moved where Claude cannot read it. The total says how many there were. */
export const SEARCH_LIMIT = 50
/** Characters of the paragraph on each side of what was found. */
const AROUND = 40

const SearchArgs = z.strictObject({
  query: z.string().max(500).refine((query) => query.trim() !== "", "give some text to look for"),
  side: z.enum(["source", "target"]).optional(),
})

/** Where the exact text is: in the English source, or with side "target" in the translation. Book order. */
export function searchBook(book: BookReader, args: { query: string; side?: "source" | "target" }) {
  const parsed = SearchArgs.safeParse(args)
  if (!parsed.success) throw new RequestError(400, `search: ${z.prettifyError(parsed.error)}`)
  const { query, side = "source" } = parsed.data
  const found = book.searchText(query, side)
  return {
    matches: found.slice(0, SEARCH_LIMIT).map((f) => {
      const at = f.text.indexOf(query)
      return { id: f.id, chapterId: f.chapterId, chapterTitle: f.chapterTitle, count: f.text.split(query).length - 1, snippet: f.text.slice(Math.max(0, at - AROUND), at + query.length + AROUND) }
    }),
    total: found.length,
  }
}

// --- writes: Claude's door. Each is the agent's change, under the id of the tool call that made it, and each is put
// to the translator first (host.ts) with what it would do.

const SET_TRANSLATION = {
  id: z.number().int().describe("The paragraph's id"),
  text: z.string().max(50_000).describe("The whole Korean translation. Each line is one block; blank lines are dropped"),
  expectVersion: z.number().int().describe("The paragraph's `version` as read gave it"),
}
const SetTranslation = z.strictObject(SET_TRANSLATION)

const EDIT_TRANSLATION = {
  id: z.number().int().describe("The paragraph's id"),
  quote: z.string().min(1).max(5_000).describe("The exact words of the translation to change: found once in it, within one block"),
  replacement: z.string().max(50_000).describe("What they become; empty to take them out"),
  expectVersion: z.number().int().describe("The paragraph's `version` as read gave it"),
}
const EditTranslation = z.strictObject(EDIT_TRANSLATION)

const SET_GLOSSARY_TERM = {
  term: z.string().trim().min(1).max(200).describe("The term as the source writes it; as the glossary has it, for one that is there"),
  translation: z.string().trim().min(1).max(200).describe("Its agreed Korean form"),
  aliases: z.array(z.string().trim().min(1).max(200)).max(20).optional().describe("The other Korean forms to accept; left out, those there stay"),
  kind: z.enum(GLOSSARY_KINDS).optional().describe("What it names; left out, what it was (other, for a new term)"),
  expectTranslation: z.string().nullable().describe("Its agreed form as glossary gave it (\"\" when not decided), or null for a term not in the glossary"),
}
const SetGlossaryTerm = z.strictObject(SET_GLOSSARY_TERM)

const ADD_TRANSLATOR_NOTE = {
  id: z.number().int().describe("The paragraph's id"),
  quote: z.string().min(1).max(500).describe("The exact words of the translation the note is on: found once in it, within one block"),
  body: z.string().trim().min(1).max(10_000).describe("The note, in Korean"),
  expectVersion: z.number().int().describe("The paragraph's `version` as read gave it"),
}
const AddTranslatorNote = z.strictObject(ADD_TRANSLATOR_NOTE)

const SET_NOTE = {
  noteId: z.number().int().describe("The note's id, as read gave it"),
  body: z.string().trim().min(1).max(10_000).describe("Its text: an author's note's Korean translation, or a translator's note as it becomes"),
  expectBody: z.string().nullable().describe("Its text as read gave it (`body`), null for none"),
}
const SetNote = z.strictObject(SET_NOTE)

/** A write as it would be made, worked out from what Claude sent before the translator is asked: what they are shown,
 *  and the making of it once allowed — under the tool call's id, so that its conversation can find it again and take it
 *  back. Each is proposed as the card is shown, and taken, as the translator's, once they allow it (docs/proposals.md
 *  §4); a glossary term the book's rules let in unasked is written as Claude's. Every tool that writes gives one;
 *  asking, the card and Undo from here know nothing else of it. */
interface Planned {
  preview: WritePreview
  propose: (library: AgentLibrary, toolUseId: string) => number
  make: (library: AgentLibrary, toolUseId: string) => Record<string, unknown>
}
/** Claude's, under its tool call, in its conversation at the model it runs at now. */
const claudes = (library: AgentLibrary, toolUseId: string) => ({ actor: "agent" as const, toolUseId, ...library.by?.() })
/** The translator's answer on Claude's card: theirs, under the card's tool call (server/commands.ts `By`). */
const answered = (toolUseId: string) => ({ actor: "translator" as const, toolUseId })
/** What a tool call proposed: a write is made only through its card — but a term the rules let in unasked. */
const proposalOf = (library: AgentLibrary, toolUseId: string): number => {
  const id = library.book.proposalOf(toolUseId)
  if (id === null) throw new Error(`tool call ${toolUseId} proposed nothing: a text of the book is written only through its card`)
  return id
}

/** What was sent, as the tool expects it, or a 400 saying what is wrong with it. */
const sent = <S extends z.ZodType>(schema: S, name: WriteToolName, input: unknown): z.infer<S> => {
  const parsed = schema.safeParse(input)
  if (!parsed.success) throw new RequestError(400, `${name}: ${z.prettifyError(parsed.error)}`)
  return parsed.data
}
const changedSince = (id: number) => new RequestError(409, `¶${id} changed since you read it; read it again before writing`)
/** The paragraph, if it is still at the version Claude read. */
const asRead = (book: BookReader, id: number, expectVersion: number): Segment => {
  const current = book.getSegments([id])[0]!
  if (current.version !== expectVersion) throw changedSince(id)
  return current
}

/** A paragraph's translation, proposed and, allowed, taken always as a draft: confirming is the translator's. Over the
 *  version read gave: checked here, and again by the commands inside their transactions — the taking over the version
 *  the card showed, so that what is written is what was shown. `quote`: the words an edit puts in, to show them. */
function translation(current: Segment, targetDoc: Doc, quote: string | null = null): Planned {
  if (docText(targetDoc) === (current.targetText ?? "")) throw new RequestError(400, `¶${current.id}'s translation is already this text`)
  return {
    preview: { kind: "translation", segmentId: current.id, before: current.targetText ?? "", after: docText(targetDoc), status: current.status, demoted: current.status === "reviewed" || current.status === "final" },
    propose(library, toolUseId) {
      try {
        return (library.writer.execute("propose", { target: "translation", segmentId: current.id, expectVersion: current.version, after: targetDoc, quote, origin: "chat" }, claudes(library, toolUseId)) as { id: number }).id
      } catch (e) {
        throw e instanceof RequestError && e.status === 409 ? changedSince(current.id) : e
      }
    },
    make(library, toolUseId) {
      try {
        library.writer.execute("acceptProposal", { id: proposalOf(library, toolUseId), expectVersion: current.version }, answered(toolUseId))
      } catch (e) {
        throw e instanceof RequestError && e.status === 409 ? changedSince(current.id) : e
      }
      const saved = library.book.getSegments([current.id])[0]!
      library.wrote?.(saved.id, current.targetText ?? "", saved.version)
      return { id: saved.id, status: saved.status, version: saved.version, targetText: saved.targetText }
    },
  }
}

/** What each tool would write, from what Claude sent — or the reason it cannot (a RequestError, said to Claude). */
const WRITERS: Record<WriteToolName, (book: BookReader, input: unknown) => Planned> = {
  /** A translator's note at words of a paragraph's translation, over the version Claude read: the server places it. */
  add_translator_note(book, input) {
    const { id, quote, body, expectVersion } = sent(AddTranslatorNote, "add_translator_note", input)
    const current = asRead(book, id, expectVersion)
    if (!current.targetDoc || !current.targetText?.trim()) throw new RequestError(400, `¶${id} has no translation yet to place a note in`)
    if (/[\r\n]/.test(quote)) throw new RequestError(400, "a note is placed at words within one block of the translation")
    const text = docText(current.targetDoc)
    const at = text.indexOf(quote)
    if (at === -1) throw new RequestError(400, `“${quote}” is not in ¶${id}'s translation`)
    if (text.indexOf(quote, at + 1) !== -1) throw new RequestError(400, `“${quote}” is in ¶${id}'s translation more than once; quote more of it`)
    return {
      preview: { kind: "note", segmentId: id, noteId: null, noteKind: "translator", quote, source: null, before: null, after: body },
      propose(library, toolUseId) {
        try {
          return (library.writer.execute("propose", { target: "new_note", segmentId: id, expectVersion, quote, after: body, origin: "chat" }, claudes(library, toolUseId)) as { id: number }).id
        } catch (e) {
          throw e instanceof RequestError && e.status === 409 ? changedSince(id) : e
        }
      },
      make(library, toolUseId) {
        const proposal = proposalOf(library, toolUseId)
        try {
          library.writer.execute("acceptProposal", { id: proposal, expectVersion }, answered(toolUseId))
        } catch (e) {
          throw e instanceof RequestError && e.status === 409 ? changedSince(id) : e
        }
        return { id: library.book.proposal(proposal).noteId }
      },
    }
  },
  /** A note's text — an author's translated, a translator's rewritten — over the text Claude read. */
  set_note(book, input) {
    const { noteId, body, expectBody } = sent(SetNote, "set_note", input)
    const note = book.getNote(noteId)
    if (!note) throw new RequestError(404, `there is no note ${noteId}`)
    const read = new RequestError(409, `note ${noteId} changed since you read it; read its paragraph again`)
    if ((note.body ?? null) !== (expectBody || null)) throw read
    if (body === note.body) throw new RequestError(400, `note ${noteId} is already this text`)
    return {
      preview: { kind: "note", segmentId: note.segmentId, noteId, noteKind: note.kind, quote: note.targetAnchor?.exact ?? null, source: note.kind === "author" ? note.bodySource : null, before: note.body, after: body },
      propose(library, toolUseId) {
        try {
          return (library.writer.execute("propose", { target: "note", noteId, was: note.body ?? null, after: body, origin: "chat" }, claudes(library, toolUseId)) as { id: number }).id
        } catch (e) {
          throw e instanceof RequestError && e.status === 409 ? read : e
        }
      },
      make(library, toolUseId) {
        try {
          library.writer.execute("acceptProposal", { id: proposalOf(library, toolUseId), was: note.body ?? null }, answered(toolUseId))
        } catch (e) {
          throw e instanceof RequestError && e.status === 409 ? read : e
        }
        return { id: noteId }
      },
    }
  },
  /** A term's agreed form, and what was named of the rest, over the form Claude read — as the translator could set it. */
  set_glossary_term(book, input) {
    const { term, translation, aliases, kind, expectTranslation } = sent(SetGlossaryTerm, "set_glossary_term", input)
    const glossary = book.listGlossary()
    const other = glossary.find((entry) => entry.term !== term && entry.term.toLowerCase() === term.toLowerCase())
    if (other) throw new RequestError(400, `the glossary has this term as “${other.term}”; use that`)
    const cur = glossary.find((entry) => entry.term === term) ?? null
    const read = new RequestError(409, `“${term}” changed since you read it; read the glossary again`)
    if (!cur && expectTranslation !== null) throw new RequestError(409, `“${term}” is not in the glossary any more; read it again`)
    if (cur && (expectTranslation === null || expectTranslation.trim() !== cur.translation.trim())) throw read
    const before = cur && { translation: cur.translation, aliases: cur.aliases, kind: cur.kind }
    const after = { translation, aliases: aliases ? aliases.join(", ") : (cur?.aliases ?? ""), kind: kind ?? cur?.kind ?? "other" }
    if (before && before.translation === after.translation && before.aliases === after.aliases && before.kind === after.kind) throw new RequestError(400, `“${term}” is already so in the glossary`)
    return {
      preview: { kind: "term", term, before, after },
      propose(library, toolUseId) {
        try {
          return (library.writer.execute("propose", { target: "term", term, was: before, after, origin: "chat" }, claudes(library, toolUseId)) as { id: number }).id
        } catch (e) {
          throw e instanceof RequestError && e.status === 409 ? read : e
        }
      },
      make(library, toolUseId) {
        // proposed as its card was shown: taken, as the translator's answer; or let in unasked by the book's rules (the
        // glossary's `auto`), which nobody takes: written as Claude's
        const proposal = library.book.proposalOf(toolUseId)
        try {
          if (proposal === null) return library.writer.execute("setGlossaryTerm", { bookId: book.getBook().id, term, ...after, was: before }, claudes(library, toolUseId)) as Record<string, unknown>
          library.writer.execute("acceptProposal", { id: proposal, was: before }, answered(toolUseId))
        } catch (e) {
          throw e instanceof RequestError && e.status === 409 ? read : e
        }
        return { term, ...after }
      },
    }
  },
  set_translation(book, input) {
    const { id, text, expectVersion } = sent(SetTranslation, "set_translation", input)
    const current = asRead(book, id, expectVersion)
    // one block a line: blank lines and the space around a line are not part of the translation
    const blocks = text.split("\n").map((line) => line.trim()).filter(Boolean)
    if (!blocks.length) throw new RequestError(400, "set_translation: the translation is empty")
    return translation(current, { type: "doc", content: blocks.map((block) => ({ type: "paragraph", content: [{ type: "text", text: block }] })) })
  },
  edit_translation(book, input) {
    const { id, quote, replacement, expectVersion } = sent(EditTranslation, "edit_translation", input)
    // the version first: words that went with a change are not reported as missing
    const current = asRead(book, id, expectVersion)
    if (!current.targetDoc || !current.targetText?.trim()) throw new RequestError(400, `¶${id} has no translation yet; write it with set_translation`)
    if (/[\r\n]/.test(quote + replacement)) throw new RequestError(400, "edit_translation changes words within one block; to change the blocks, use set_translation")
    const text = docText(current.targetDoc)
    const at = text.indexOf(quote)
    if (at === -1) throw new RequestError(400, `“${quote}” is not in ¶${id}'s translation`)
    if (text.indexOf(quote, at + 1) !== -1) throw new RequestError(400, `“${quote}” is in ¶${id}'s translation more than once; quote more of it`)
    const targetDoc = replaceRange(current.targetDoc, at, at + quote.length, replacement)
    // a blank line already there is the translator's; this edit may not make another
    const blanks = (doc: Doc) => docText(doc).split("\n").filter((block) => !block.trim()).length
    if (blanks(targetDoc) > blanks(current.targetDoc)) throw new RequestError(400, "the edit would empty a block; to take a block out, use set_translation")
    return translation(current, targetDoc, replacement || null)
  },
}

function planned(book: BookReader, name: string, input: unknown): Planned {
  if (!Object.hasOwn(WRITERS, name)) throw new RequestError(404, `${name} is not something Claude can write with`)
  return WRITERS[name as WriteToolName](book, input)
}

/** What Claude's write would do. Nothing is written. */
export function previewWrite(book: BookReader, name: string, input: unknown): WritePreview {
  return planned(book, name, input).preview
}

/** What Claude's tools work on. `wrote` hears of each write of a translation once it is made: the paragraph, the
 *  translation it had before ("" for none), and the version it has now. It is told in the tool's own call, so it never
 *  waits on what Claude Code streams. */
export interface AgentLibrary extends Library {
  wrote?: (segmentId: number, before: string, version: number) => void
  /** The conversation these tools are Claude's in, and the model it runs at now: kept with each write (docs/records.md §3.1). */
  by?: () => { conversationId: string; model: string }
  /** Whether a write was put in the translator's proposals unasked (`queue` mode), and is not to be made. */
  queued?: (toolUseId: string) => boolean
  /** Hears each answer a tool gives Claude, exactly as it goes, before it goes; throws when it cannot keep it. */
  sent?: (tool: string, toolUseId: string, text: string) => void
}

const ADD_FINDING = {
  text: z.string().trim().min(1).max(2000).describe("The fact, in one Korean sentence"),
  date: FactDate.optional().describe("When it was, as precisely as known: 1899, 1899-03 or 1899-03-30; ~ after for about"),
  tags: z.array(z.enum(FACT_TAGS)).max(FACT_TAGS.length).optional().describe("author-view: the author's view, not a fact; computed-date: a date worked out; needs-source: not shown by a source yet; conversion: a unit converted; allusion: what the book alludes to; differs: sources disagree"),
  evidence: z.array(FoundEvidence).min(1).max(20).describe(
    "What it rests on, at least one: words of a paragraph ({kind: \"book\", segmentId, quote}: exact, once in its English source); " +
      "words of a page of the web you read ({kind: \"web\", page: {url, title, publisher, tier}, quote}: tier 1 a record of the time, 2 a study of it, 3 an encyclopedia); " +
      "or a sum worked out ({kind: \"calc\", text})",
  ),
  segmentId: z.number().int().nullable().describe("The paragraph it is of; null when it is of a chapter as a whole"),
  chapterId: z.number().int().nullable().describe("The chapter it is of, when it is of no one paragraph; null otherwise"),
  parentId: z.number().int().nullable().describe("The translator's note for readers you looked it up for, as read gives it in forReaders; null for none"),
}
const AddFinding = z.strictObject(ADD_FINDING)

/** Put what Claude found in the wiki's inbox, as Claude's, under the tool call that made it: for the translator to take
 *  into the wiki or leave out. Kept once: the same fact found again is the one there, left out or not. */
export function addFinding(library: AgentLibrary, input: unknown, toolUseId: string) {
  const parsed = AddFinding.safeParse(input)
  if (!parsed.success) throw new RequestError(400, `add_finding: ${z.prettifyError(parsed.error)}`)
  const { text, date, tags = [], evidence, segmentId, chapterId, parentId } = parsed.data
  if (!toolUseId) throw new Error("add_finding: the tool call has no id")
  const payload = { text, ...(date !== undefined && { date }), tags, entryIds: [], evidence }
  return library.writer.execute("addInboxFinding", { kind: "fact", segmentId, chapterId, parentId, payload }, { actor: "agent", toolUseId, ...library.by?.() }) as { id: number }
}

/** Propose Claude's write as its card is shown: the proposal's number. Refused, with why, where it cannot be made. */
export function proposeWrite(library: AgentLibrary, name: string, input: unknown, toolUseId: string): number {
  const plan = planned(library.book, name, input)
  if (!toolUseId) throw new Error(`${name}: the tool call has no id`)
  return plan.propose(library, toolUseId)
}

/** What Claude is told of a write put in the translator's proposals unasked: nothing is written, and it goes on. */
export const QUEUED = "Put in the translator's proposals: nothing is written to the book until they take it. Go on; the book reads as it did."

/** Make Claude's write, as it was shown: take what it proposed, as the translator's — or a term the rules let in unasked,
 *  as Claude's. One put in the translator's proposals unasked is not made: Claude is told so, and goes on. */
export function makeWrite(library: AgentLibrary, name: string, input: unknown, toolUseId: string) {
  const plan = planned(library.book, name, input)
  // without the tool call's id the change could not be found again by its turn, to be taken back
  if (!toolUseId) throw new Error(`${name}: the tool call has no id`)
  if (library.queued?.(toolUseId)) return { proposed: proposalOf(library, toolUseId), written: false, said: QUEUED }
  return plan.make(library, toolUseId)
}

// --- what may leave: every answer a tool gives Claude is checked against its own shape here, just before it goes. Only
// these fields, and only text and numbers in them: no page image, no path, nothing of where a paragraph is on the scan.
// An answer with anything else is not sent (docs/assistant.md §12).

/** A write put in the translator's proposals unasked, not made (`queue` mode): its proposal's number, and so. */
const QUEUED_WRITE = z.strictObject({ proposed: z.int(), written: z.literal(false), said: z.literal(QUEUED) })
const WRITTEN_TRANSLATION = z.union([z.strictObject({ id: z.int(), status: z.enum(SEGMENT_STATUSES), version: z.int(), targetText: z.string().nullable() }), QUEUED_WRITE])
const NOTE_ID = z.strictObject({ id: z.int() })
export const OUTPUTS: Record<ToolName, z.ZodType> = {
  book: z.strictObject({
    title: z.string(),
    author: z.string().nullable(),
    chapters: z.array(z.strictObject({ id: z.int(), idx: z.int(), title: z.string(), startPage: z.int().nullable(), paragraphs: z.int(), translated: z.int() })),
  }),
  read: z.strictObject({
    segments: z.array(z.strictObject({
      id: z.int(), chapterId: z.int(), idx: z.int(), kind: z.enum(SEGMENT_KINDS), pageStart: z.int(), pageEnd: z.int(), status: z.enum(SEGMENT_STATUSES), version: z.int(),
      sourceText: z.string(), targetText: z.string(),
      notes: z.array(z.strictObject({ id: z.int(), kind: z.enum(["author", "translator"]), source: z.string().nullable(), body: z.string().nullable(), placedAt: z.string().nullable() })).optional(),
      forReaders: z.array(z.strictObject({ id: z.int(), words: z.string(), line: z.string() })).optional(),
    })),
    next: z.union([z.strictObject({ chapterId: z.int(), from: z.int() }), z.strictObject({ ids: z.array(z.int()) })]).optional(),
  }),
  glossary: z.strictObject({ entries: z.array(z.strictObject({ term: z.string(), translation: z.string(), aliases: z.array(z.string()), kind: z.enum(GLOSSARY_KINDS) })) }),
  search: z.strictObject({ matches: z.array(z.strictObject({ id: z.int(), chapterId: z.int(), chapterTitle: z.string(), count: z.int(), snippet: z.string() })), total: z.int() }),
  set_translation: WRITTEN_TRANSLATION,
  edit_translation: WRITTEN_TRANSLATION,
  set_glossary_term: z.union([z.strictObject({ term: z.string(), translation: z.string(), aliases: z.string(), kind: z.enum(GLOSSARY_KINDS) }), QUEUED_WRITE]),
  add_translator_note: z.union([NOTE_ID, QUEUED_WRITE]),
  set_note: z.union([NOTE_ID, QUEUED_WRITE]),
  add_finding: NOTE_ID,
}
type ToolName = (typeof READ_TOOL_NAMES)[number] | WriteToolName | (typeof INBOX_TOOL_NAMES)[number]

/** A tool's answer: as text for the model, and as it is for whoever reads the stream — once it is what the tool may say. */
const result = (name: ToolName, data: Record<string, unknown>) => {
  const allowed = OUTPUTS[name].safeParse(data)
  if (!allowed.success) throw new Error(`${name} would have said more than it may: ${z.prettifyError(allowed.error)}`)
  return { content: [{ type: "text" as const, text: JSON.stringify(data) }], structuredContent: data }
}
/** What went wrong, said to Claude as the tool's error: it can read again, or say so. */
const failed = (e: unknown) => ({ content: [{ type: "text" as const, text: e instanceof Error ? e.message : String(e) }], isError: true })
/** Said to Claude when a tool fails in a way fitz did not mean. What failed may name a file or a folder, and what is
 *  thrown out of a tool reaches the model as it is: so only the log hears it. */
const UNEXPECTED = "fitz could not answer this. The translator can see why in the app's log."
const answer = (library: AgentLibrary, name: ToolName, make: () => Record<string, unknown>) => async (extra: unknown) => {
  let said
  try {
    said = result(name, make())
  } catch (e) {
    // a RequestError is fitz's own word to Claude: what was wrong with what it asked
    if (e instanceof RequestError) said = failed(e)
    else {
      console.error("a fitz tool failed:", e)
      said = failed(new Error(UNEXPECTED))
    }
  }
  // what is not kept does not go: in its place, only the words above, which are the same every time
  try {
    library.sent?.(name, toolUseIdOf(extra), said.content[0]!.text)
  } catch (e) {
    console.error(`what ${name} said could not be kept, and was not sent:`, e)
    return failed(new Error(UNEXPECTED))
  }
  return said
}
// read tools never change anything; alwaysLoad keeps them in the prompt, so Claude does not have to look them up first
const READ_ONLY = { annotations: { readOnlyHint: true }, alwaysLoad: true }

const WRITES = { annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true }, alwaysLoad: true }

/** The id Claude Code gives a tool call, as it hands it to the tool (measured, 2.1.332): the same as the stream's
 *  tool_use.id. "" when it is not there. */
const toolUseIdOf = (extra: unknown): string => {
  const meta = typeof extra === "object" && extra !== null ? (extra as { _meta?: unknown })._meta : undefined
  const id = typeof meta === "object" && meta !== null ? (meta as Record<string, unknown>)["claudecode/toolUseId"] : undefined
  return typeof id === "string" ? id : ""
}

export function fitzServer(library: AgentLibrary) {
  return createSdkMcpServer({ name: "fitz", version: "1", tools: fitzTools(library) })
}

export function fitzTools(library: AgentLibrary) {
  const { book } = library
  return [
    tool("book", "The book being translated: its title and author, and its chapters in order with how many paragraphs each has and how many are translated.", {}, (_args, extra) => answer(library, "book", () => bookOverview(book))(extra), READ_ONLY),
    tool(
      "read",
      "Read paragraphs: the English source, the Korean translation so far (empty if none), its status, and its version. " +
        "Give `ids`, or `chapterId` for a whole chapter. With one id, `around: n` adds n paragraphs before and after it in the same chapter. " +
        "Long reads stop part way and return `next`: call read again with exactly those arguments to continue.",
      {
        ids: z.array(z.number().int()).min(1).max(200).optional().describe("Paragraph ids, returned in book order"),
        chapterId: z.number().int().optional().describe("Read a chapter's paragraphs in order"),
        around: z.number().int().min(1).max(10).optional().describe("With exactly one id: paragraphs on each side to include"),
        from: z.number().int().min(0).optional().describe("With chapterId: start at this paragraph idx (as given in `next`)"),
      },
      (args, extra) => answer(library, "read", () => readParagraphs(book, args))(extra),
      READ_ONLY,
    ),
    tool(
      "glossary",
      "The book's glossary: each English term with its agreed Korean form (`translation`), the other accepted forms (`aliases`), and its kind. " +
        "Write a term in its agreed form; an empty translation means the form is not decided yet.",
      {},
      (_args, extra) => answer(library, "glossary", () => glossaryEntries(book))(extra),
      READ_ONLY,
    ),
    tool(
      "search",
      "Find the paragraphs whose English source — or, with side \"target\", whose Korean translation — holds the exact text (case counts). " +
        `Gives each paragraph's id and chapter, how many times the text is in it, and the words around the first. At most ${SEARCH_LIMIT} paragraphs, in book order; \`total\` says how many there are.`,
      {
        query: z.string().min(1).max(500).describe("The exact text to find"),
        side: z.enum(["source", "target"]).optional().describe("source (the default): the English; target: the translation so far"),
      },
      (args, extra) => answer(library, "search", () => searchBook(book, args))(extra),
      READ_ONLY,
    ),
    tool(
      "set_translation",
      "Write a paragraph's Korean translation, replacing all of what is there. The translator is shown the change and decides whether it is made. " +
        "It is saved as a draft (a confirmed paragraph goes back to draft). Give `expectVersion`, the paragraph's `version` as read gave it; " +
        "if the paragraph changed since, nothing is written and you must read it again.",
      SET_TRANSLATION,
      (args, extra) => answer(library, "set_translation", () => makeWrite(library, "set_translation", args, toolUseIdOf(extra)))(extra),
      WRITES,
    ),
    tool(
      "edit_translation",
      "Change some words of a paragraph's Korean translation and keep the rest as it is. `quote` is the exact words to change, found once in the translation; `replacement` is what they become. " +
        "The translator is shown the change and decides whether it is made. It is saved as a draft (a confirmed paragraph goes back to draft). Give `expectVersion`, the paragraph's `version` as read gave it; " +
        "if the paragraph changed since, nothing is written and you must read it again. For a first translation, or to change most of one, use set_translation.",
      EDIT_TRANSLATION,
      (args, extra) => answer(library, "edit_translation", () => makeWrite(library, "edit_translation", args, toolUseIdOf(extra)))(extra),
      WRITES,
    ),
    tool(
      "set_glossary_term",
      "Set a glossary term's agreed Korean form — and, if you name them, its other accepted forms and what it names — or add a term the glossary does not have. " +
        "The translator is shown the change and decides whether it is made. Give `expectTranslation`, the agreed form as glossary gave it (\"\" when not decided), or null for a new term; " +
        "if the glossary changed since, nothing is set and you must read it again.",
      SET_GLOSSARY_TERM,
      (args, extra) => answer(library, "set_glossary_term", () => makeWrite(library, "set_glossary_term", args, toolUseIdOf(extra)))(extra),
      WRITES,
    ),
    tool(
      "add_translator_note",
      "Add a translator's note at some words of a paragraph's Korean translation. `quote` is the exact words it is on, found once in the translation, within one block. " +
        "The translator is shown the note and decides whether it is made. Give `expectVersion`, the paragraph's `version` as read gave it; if the paragraph changed since, nothing is made and you must read it again.",
      ADD_TRANSLATOR_NOTE,
      (args, extra) => answer(library, "add_translator_note", () => makeWrite(library, "add_translator_note", args, toolUseIdOf(extra)))(extra),
      WRITES,
    ),
    tool(
      "add_finding",
      "Put a fact you found — about someone or something the book names, or something it assumes — in the wiki's inbox, with what it rests on. " +
        "It does not go into the book or its wiki: the translator takes it into the wiki or leaves it out. Found again, the same fact is the one already there. " +
        "Give the paragraph it is of (segmentId), or for a chapter as a whole its chapterId; and parentId when you looked it up for a note for readers that read gave.",
      ADD_FINDING,
      (args, extra) => answer(library, "add_finding", () => addFinding(library, args, toolUseIdOf(extra)))(extra),
      WRITES,
    ),
    tool(
      "set_note",
      "Write a note's text: an author's note's Korean translation (read gives the note in English as `source`), or a translator's note as it becomes. " +
        "The translator is shown the change and decides whether it is made. Give `expectBody`, its text as read gave it (`body`), null for none; if it changed since, nothing is written and you must read it again.",
      SET_NOTE,
      (args, extra) => answer(library, "set_note", () => makeWrite(library, "set_note", args, toolUseIdOf(extra)))(extra),
      WRITES,
    ),
  ]
}
