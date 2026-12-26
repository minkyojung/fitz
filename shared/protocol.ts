// What the page asks of the server and what it gets back: one closed list, used by both ends.
// The server checks every params it receives; the page checks every result. The shapes follow the existing
// database (docs/data-contract.md) and keep the prototype's field names.
import { z } from "zod"

import { Failure } from "./checks.ts"
import { KeptWiki, TakeInto } from "./wiki.ts"

/** Said by both ends when they first meet; a mismatch is an error, never a guess. Raised whenever a shape here changes. */
export const PROTOCOL_VERSION = 55

// A paragraph's text as the editor keeps it (ProseMirror JSON): doc → paragraph → text, nothing else.
// A text node may carry marks (the prototype's review editor can set italic); they are passed on as they are.
const Mark = z.looseObject({ type: z.string() })
const TextNode = z.strictObject({ type: z.literal("text"), text: z.string(), marks: z.array(Mark).optional() })
const ParagraphNode = z.strictObject({ type: z.literal("paragraph"), content: z.array(TextNode).optional() })
export const Doc = z.strictObject({ type: z.literal("doc"), content: z.array(ParagraphNode).min(1) })
export type Doc = z.infer<typeof Doc>

/** Where a paragraph is on a scanned page, as fractions (0–1) of the page's width and height. One per page it is on. */
export const Box = z.strictObject({ pageNo: z.int(), x0: z.number(), y0: z.number(), x1: z.number(), y1: z.number() })
export type Box = z.infer<typeof Box>

/** A scanned page. `pageNo` is the number printed on it (0 or below for front matter); `pdfIndex` is its place in the PDF. */
export const Page = z.strictObject({ pageNo: z.int(), pdfIndex: z.int(), image: z.string() })
export type Page = z.infer<typeof Page>

export const Book = z.strictObject({
  id: z.int(),
  title: z.string(),
  author: z.string().nullable(),
})
export type Book = z.infer<typeof Book>

export const Chapter = z.strictObject({
  id: z.int(),
  /** Order in the book, from 0. */
  idx: z.int(),
  title: z.string(),
  startPage: z.int().nullable(),
  segmentCount: z.int(),
  /** Paragraphs that have a translation (target_doc is not NULL). */
  translatedCount: z.int(),
  /** Paragraphs whose status is reviewed or final. */
  confirmedCount: z.int(),
  /** Paragraphs checked against the original page. */
  verifiedCount: z.int(),
  /** Translated paragraphs whose source changed when the book moved to another edition, not looked at yet. */
  sourceChangedCount: z.int(),
})
export type Chapter = z.infer<typeof Chapter>

export const SEGMENT_KINDS = ["paragraph", "heading", "blockquote", "caption", "verse"] as const
export const SEGMENT_STATUSES = ["untranslated", "draft", "reviewed", "final"] as const

export const SIDES = ["source", "target"] as const
export type Side = (typeof SIDES)[number]

/** Text typed but not saved — the source in review, the translation in translate — kept by the server while an edit is
 *  open, so a crash or a refused save loses nothing. Not part of the book's history. */
export const Draft = z.strictObject({
  doc: Doc,
  /** The paragraph's version when the edit began; another version now means the paragraph changed since. */
  baseVersion: z.int(),
  savedAt: z.string(),
})
export type Draft = z.infer<typeof Draft>

export const Segment = z.strictObject({
  id: z.int(),
  chapterId: z.int(),
  /** Order in the chapter, from 0. */
  idx: z.int(),
  kind: z.enum(SEGMENT_KINDS),
  pageStart: z.int(),
  pageEnd: z.int(),
  sourceText: z.string(),
  sourceDoc: Doc,
  /** The source as the import extracted it, never changed since; null where there is none (inserted, split off). */
  ocrText: z.string().nullable(),
  /** Where it is on the scan. */
  boxes: z.array(Box),
  /** null = not translated (the prototype said ""). */
  targetText: z.string().nullable(),
  targetDoc: Doc.nullable(),
  status: z.enum(SEGMENT_STATUSES),
  verified: z.boolean(),
  version: z.int(),
  /** What is being typed into either side and not saved. */
  drafts: z.strictObject({ source: Draft.nullable(), target: Draft.nullable() }),
  /** The source this paragraph was translated from, where the book has since moved to another edition that words it
   *  differently and the translator has not looked at the change yet. null otherwise. */
  sourceBefore: z.string().nullable(),
})
export type Segment = z.infer<typeof Segment>

/** What a save may change of a paragraph. Left out = left as it is. */
export const SegmentPatch = z.strictObject({
  /** The source as plain text; `sourceDoc` wins when both are sent. */
  sourceText: z.string().optional(),
  /** One paragraph. */
  sourceDoc: Doc.optional(),
  kind: z.enum(SEGMENT_KINDS).optional(),
  verified: z.boolean().optional(),
  /** One or more paragraphs; null takes the translation away. */
  targetDoc: Doc.nullable().optional(),
  status: z.enum(SEGMENT_STATUSES).optional(),
})
export type SegmentPatch = z.infer<typeof SegmentPatch>

export const GLOSSARY_KINDS = ["person", "place", "org", "work", "other"] as const
/** What a glossary term is agreed to be in Korean. */
const agreed = {
  /** The agreed form; empty while it is not decided. */
  translation: z.string(),
  /** Other accepted forms, separated by commas. */
  aliases: z.string(),
  kind: z.enum(GLOSSARY_KINDS),
}
export const GlossaryTerm = z.strictObject({ term: z.string(), ...agreed })
export type GlossaryTerm = z.infer<typeof GlossaryTerm>
/** A term's entry, without the term: what a proposal of it holds (docs/proposals.md §4). */
export const TermEntry = z.strictObject(agreed)
export type TermEntry = z.infer<typeof TermEntry>
/** A term, and where it is in the book: in how many paragraphs of the source, and the first of them. */
export const GlossaryTermInBook = GlossaryTerm.extend({ mentions: z.int(), first: z.strictObject({ segmentId: z.int(), chapterId: z.int() }).nullable() })
export type GlossaryTermInBook = z.infer<typeof GlossaryTermInBook>
/** What a page last saw of a term: a change that names something else than what is there is refused (409). */
const GlossarySeen = z.strictObject(agreed)

/** Some words of a text, and what is around them (shared/anchor.ts): where they are now is looked for. */
const StoredAnchor = z.strictObject({ exact: z.string(), prefix: z.string(), suffix: z.string(), start: z.int(), end: z.int() })
/** A note: the author's, from the book, or the translator's. */
export const Note = z.strictObject({
  id: z.int(),
  segmentId: z.int(),
  kind: z.enum(["author", "translator"]),
  /** An author's note: where the book has it, in the source. */
  sourceAnchor: StoredAnchor.nullable(),
  /** The words of the translation it is placed at; null while it is not placed. */
  targetAnchor: StoredAnchor.nullable(),
  /** An author's note as the book has it. */
  bodySource: z.string().nullable(),
  /** A translator's note, or the translation of an author's; null while it has none. */
  body: z.string().nullable(),
  /** The note is tied to its paragraph. The import could not tie every author's note: one that is not is at a guess. */
  linked: z.boolean(),
  /** An author's note: the page it is on in the book's own notes, and the words it is on, where the import found them. */
  page: z.int().nullable(),
  quote: z.string().nullable(),
})
export type Note = z.infer<typeof Note>
/** Some words of a paragraph's translation (or, for a memo, of the side it names), as the page sees it: offsets into
 *  its text at that version. The server makes the anchor; another version now is refused (409). */
const Place = z.strictObject({ start: z.int(), end: z.int(), expectVersion: z.int() })
const NoteId = z.strictObject({ id: z.int() })

/** What a translation memo is about, as the three things a translator does (docs/understanding.md §2.2): how the
 *  source is read, whether what it says is so, how it is put in Korean. */
export const MEMO_KINDS = ["meaning", "fact", "wording"] as const
export const MemoKind = z.enum(MEMO_KINDS)
export type MemoKind = z.infer<typeof MemoKind>
/** A translation memo: what the translator notes of some words of the source or the translation. Not for the reader (a
 *  note is): for the editor (`external`: it leaves the app, as a comment in the Word file) or for themselves. */
export const Memo = z.strictObject({
  id: z.int(),
  segmentId: z.int(),
  side: z.enum(["source", "target"]),
  /** The words it is on, in its side's text; where they are now is looked for. null: on the paragraph alone. */
  anchor: StoredAnchor.nullable(),
  body: z.string(),
  /** null: one from before this app, not yet said to be of a kind. */
  kind: MemoKind.nullable(),
  external: z.boolean(),
  /** Decided, with the reason in its words: it stays, and leaves the app all the same if it is external. */
  done: z.boolean(),
  author: z.enum(["translator", "agent", "editor"]),
  createdAt: z.string(),
})
export type Memo = z.infer<typeof Memo>

/** How Claude Code is signed in: whether it is, and how — "claude.ai" (a subscription), "apiKey" (billed by use), "none". */
/** How hard Claude thinks, as the SDK names the levels, lowest first. */
export const EFFORTS = ["low", "medium", "high", "xhigh", "max"] as const
export const Effort = z.enum(EFFORTS)
export type Effort = z.infer<typeof Effort>

/** The model and effort a conversation's Claude is run at, as chosen for it. */
export const Choice = z.strictObject({ model: z.string().min(1).max(200), effort: Effort })
export type Choice = z.infer<typeof Choice>
/** What a new conversation starts at while nothing else is chosen: explicit, as Claude Code's own default is the
 *  terminal's choice. */
export const DEFAULT_CHOICE: Choice = { model: "claude-opus-5-5", effort: "medium" }

/** The most the translator's principles may hold: they go to Claude with every request of a new conversation. */
export const PRINCIPLES_MAX = 4000
/** The translator's principles, which Claude follows in the Korean it writes (docs/settings.md §2.3): as the book keeps
 *  them (null: none kept, and the app's own stand), and the app's own. A new conversation is begun with them; one
 *  begun before keeps those it began with (Claude Code's own rule, measured). */
export const Principles = z.strictObject({ text: z.string().max(PRINCIPLES_MAX).nullable(), standard: z.string() })
export type Principles = z.infer<typeof Principles>

/** A day of the calendar, `YYYY-MM-DD`, as it is in Korea (docs/states.md §6). One the calendar does not have is not one. */
const Day = z.iso.date()
/** The book's schedule (docs/cycles.md §2): the day it is handed over (null: none set yet), the days of the week worked,
 *  as ISO 8601 numbers them (1 Monday … 7 Sunday), and the days off. The lists are kept in order, without repeats. */
export const Schedule = z.strictObject({ deadline: Day.nullable(), workdays: z.array(z.int().min(1).max(7)).min(1), daysOff: z.array(Day) })
export type Schedule = z.infer<typeof Schedule>
/** A week, named by its Monday (docs/states.md §6). */
export const Week = Day.refine((day) => new Date(`${day}T00:00:00Z`).getUTCDay() === 1, "a week is named by its Monday")

/** What the book lets Claude do at all (docs/proposals.md §3), by what it touches: look on the web; write a translation
 *  where a paragraph has none (draft); change the words of one there is (phrase); a note; the wiki's inbox; the glossary.
 *  How the translator has a say in what is let — asked then and there, or later from a list — is the conversation's
 *  mode, not the book's. What readers will read is never written unasked: only the glossary may be `auto`, written in
 *  any mode but read-only without asking, and recorded. */
export const AiRules = z.strictObject({
  web: z.enum(["on", "off"]),
  draft: z.enum(["on", "off"]),
  phrase: z.enum(["on", "off"]),
  note: z.enum(["on", "off"]),
  wiki: z.enum(["on", "off"]),
  glossary: z.enum(["on", "off", "auto"]),
})
export type AiRules = z.infer<typeof AiRules>
/** The rules of a book that sets none: all on, where fitz has been. Never changed under a book: the record of what was
 *  let when (docs/proposals.md §6) is read from the rules' changes, and a book that set none is at these. */
export const NO_RULES: AiRules = { web: "on", draft: "on", phrase: "on", note: "on", wiki: "on", glossary: "on" }

/** Something that came into Triage, left as it is (docs/triage.md §3): an author's note with no place, by its number —
 *  left so wherever it is; or what a check found in a paragraph (shared/checks.ts: a glossary term, or a note whose words
 *  are gone), at the paragraph's version it was found at — the paragraph changed, it is open again. */
export const KeepIssue = z.discriminatedUnion("kind", [
  z.strictObject({ kind: z.literal("note"), ref: z.string().regex(/^note:[1-9]\d*$/) }),
  z.strictObject({ kind: z.literal("check"), segmentId: z.int(), ref: z.string().regex(/^(term:.+|note:[1-9]\d*)$/), version: z.int() }),
])
export type KeepIssue = z.infer<typeof KeepIssue>

/** Where a proposal came from (docs/proposals.md §4): Claude in a conversation, a draft asked of Claude on a paragraph,
 *  a check, or the editor's Word file come back. */
export const PROPOSAL_ORIGINS = ["chat", "draft", "check", "docx"] as const

/** What comes into Triage (docs/triage.md §1): a paragraph's source changed by another edition, an author's note with no
 *  place, what a check found in Claude's translation, a text someone other than the translator proposed. */
export const TRIAGE_KINDS = ["source", "note", "check", "proposal"] as const
/** Something that came into the book, read where it is (docs/triage.md §4). Closed by what it points to being fixed, it
 *  is gone from the list; closed from the list, it is here closed. */
export const TriageItem = z.strictObject({
  /** Its name: source:120, note:37, check:88:term:inspector. */
  key: z.string(),
  kind: z.enum(TRIAGE_KINDS),
  /** Where it is; none for what is of no paragraph — a glossary term proposed — which comes before the book's. */
  segmentId: z.int().nullable(),
  chapterId: z.int().nullable(),
  /** One line: what changed in the source, the note's first line, the term and its forms, what a proposal changes. */
  title: z.string(),
  /** The source's words it points to — a check's term — to find where else the book has them. */
  words: z.string().nullable(),
  /** A note's or a check's: what it is, of its kind, as keepIssue is sent it. */
  ref: z.string().nullable(),
  /** A check's: the paragraph's version it was found at, which the paragraph is at now. */
  version: z.int().nullable(),
  state: z.enum(["open", "done", "canceled"]),
  /** A source change looked at, something left as it is, a proposal taken (as it was or edited) or turned down. */
  resolution: z.enum(["seen", "kept", "accepted", "edited", "rejected"]).nullable(),
  /** When it came in, where the book keeps that: an author's note's, a proposal's. A source change and a check's result
   *  have none. */
  at: z.string().nullable(),
  closedAt: z.string().nullable(),
  /** One left as it is: what reopenIssue is sent. */
  issueId: z.int().nullable(),
  /** A proposal's number: what getProposal, acceptProposal, rejectProposal and reopenProposal are sent. */
  proposalId: z.int().nullable(),
})
export type TriageItem = z.infer<typeof TriageItem>

/** A proposal as Triage shows it (docs/proposals.md §4): who proposed it, from where and why; the text then, the one
 *  proposed and the one there now; and, open, what taking it as it is would write now — worked out as the taking works
 *  it out (shared/merge-text.ts), so that what is shown is what is written. */
export const ProposalView = z.strictObject({
  id: z.int(),
  target: z.enum(["translation", "note", "new_note", "term"]),
  /** Its paragraph — a note's, where the note is now — and chapter; none for a glossary term, or a note taken away since. */
  segmentId: z.int().nullable(),
  chapterId: z.int().nullable(),
  /** The note whose text it is; a new note's, once taken. */
  noteId: z.int().nullable(),
  /** A glossary term's: the term. */
  term: z.string().nullable(),
  origin: z.enum(PROPOSAL_ORIGINS),
  /** Who proposed it, as the change log has it; Claude's at which model, in which conversation. */
  by: z.enum(["translator", "agent", "editor"]).nullable(),
  model: z.string().nullable(),
  conversationId: z.string().nullable(),
  why: z.string().nullable(),
  quote: z.string().nullable(),
  /** The texts: then (none: there was none), proposed, and now — a new note's are the translation then and now, and the
   *  note; a term's are its entry, in a line. */
  before: z.string().nullable(),
  after: z.string(),
  now: z.string().nullable(),
  /** A translation's: the paragraph's version it was proposed at. */
  baseVersion: z.int().nullable(),
  state: z.enum(["open", "done", "canceled"]),
  resolution: z.enum(["accepted", "edited", "rejected"]).nullable(),
  createdAt: z.string(),
  closedAt: z.string().nullable(),
  /** Open: what taking it as it is would do now — as proposed (`clean`), laid on the text there now (`merged`), or nothing
   *  until it is edited: changed since in the words it changes (`conflict`). Closed, or of a note taken away: none. */
  outcome: z.enum(["clean", "merged", "conflict"]).nullable(),
  /** What taking it as it is would write now; none where it cannot be taken so. */
  result: z.string().nullable(),
  /** A translation's, open and to be taken as it is: what would be wrong in the paragraph if it were taken now — the
   *  checks Claude's turns get (shared/rules), from the translation there now to `result`; none where there is nothing
   *  to check: closed, changed where it changes, or not a translation. */
  findings: z.array(Failure).nullable(),
})
export type ProposalView = z.infer<typeof ProposalView>

/** A paragraph whose source has some words, as Triage's evidence shows it (docs/triage.md §4). */
export const Use = z.strictObject({
  segmentId: z.int(),
  chapterId: z.int(),
  source: z.string(),
  /** Its translation; null where it has none yet. */
  target: z.string().nullable(),
  /** Whether the translation has one of the glossary's forms for the words, judged as the checks judge it
   *  (shared/glossary-rule.ts); null where nothing is judged: the glossary has no form for them, or the paragraph no
   *  translation. What it has instead is not guessed at. */
  asGlossary: z.boolean().nullable(),
})
export type Use = z.infer<typeof Use>
/** Where the book has some words in its source, in the order of the book: found as the checks find a glossary term — a
 *  whole word in any case, with a possessive or plural tail — so that every paragraph a check names is among them. */
export const Uses = z.strictObject({
  words: z.string(),
  /** The glossary's forms for the words — its agreed translation, then the others it takes; none where it has no entry
   *  for them, or one with no agreed form yet. */
  forms: z.array(z.string()),
  places: z.array(Use),
})
export type Uses = z.infer<typeof Uses>
/** A translation a paragraph had, and when it was replaced. */
export const EarlierTranslation = z.strictObject({ text: z.string(), replacedAt: z.string() })
export type EarlierTranslation = z.infer<typeof EarlierTranslation>

/** What a work item is for (docs/cycles.md §2): a first translation, a polish of it, or the chapter's guide for readers. */
export const WORK_KINDS = ["draft", "polish", "guide"] as const
/** Where a work item is (docs/states.md §1): waiting, finished (a guide), or dropped from the plan. A draft or a polish
 *  is never finished here: that it is done is read from its paragraphs. */
export const WorkItem = z.strictObject({
  id: z.int(),
  kind: z.enum(WORK_KINDS),
  chapterId: z.int(),
  /** The paragraph it starts at, its cut point; null: the chapter's beginning. Its end is not kept: it runs up to the next
   *  item of its chapter and kind that is not dropped, or to the chapter's end. */
  startId: z.int().nullable(),
  /** The paragraphs it takes in now, the first and the last; null: none — dropped, or another item starts where it does. */
  covers: z.strictObject({ first: z.int(), last: z.int() }).nullable(),
  /** null: not in a week yet (Linear's backlog). */
  week: Week.nullable(),
  /** Its place in its week. */
  ord: z.number(),
  state: z.enum(["open", "done", "canceled"]),
  resolution: z.enum(["finished", "dropped"]).nullable(),
  closedAt: z.string().nullable(),
  createdAt: z.string(),
})
export type WorkItem = z.infer<typeof WorkItem>

/** A work item not dropped, as the Cycle shows it (docs/cycles.md §3): how much of it there is, in words of the source. */
export const CycleItem = WorkItem.extend({
  /** In the paragraphs it takes in; a guide's are none. */
  words: z.int(),
  /** Of those, in paragraphs done: drafted (not untranslated) for a draft, reviewed or final for a polish. */
  doneWords: z.int(),
  /** A draft or a polish when all its paragraphs are done; a guide when it is finished. */
  done: z.boolean(),
  /** Not done, and in a week before this one: shown as carried over, its week left as it is. */
  carried: z.boolean(),
  /** The first of its paragraphs not done yet: where to go on. */
  next: z.int().nullable(),
})
export type CycleItem = z.infer<typeof CycleItem>
/** What the Cycle shows (docs/cycles.md §3): the plan held against what is done. Nothing in it is a forecast. Counts of
 *  work are in words of the source; days are workdays, the days off left out. */
export const Cycle = z.strictObject({
  /** Today in Korea, and its week. */
  today: Day,
  week: Week,
  deadline: Day.nullable(),
  /** From today to the deadline, both in; null: no deadline. */
  workdaysLeft: z.int().nullable(),
  /** The whole book: its words, and those in paragraphs drafted and polished. */
  book: z.strictObject({ words: z.int(), drafted: z.int(), polished: z.int() }),
  /** This week's items and those carried over: their words not done yet, and the workdays left this week, today in. */
  thisWeek: z.strictObject({ wordsLeft: z.int(), workdaysLeft: z.int() }),
  /** Whether the plan holds all that is left: all naught when it does. Words not done that no draft or polish item takes
   *  in; chapters with no guide; items not done in no week; and in a week after the deadline's (null: no deadline). */
  plan: z.strictObject({ undraftedOutside: z.int(), unpolishedOutside: z.int(), chaptersWithoutGuide: z.int(), unscheduled: z.int(), afterDeadline: z.int().nullable() }),
  /** For reference, never to judge by: the words drafted and polished in the last 14 days, today in, and the workdays in them. */
  pace: z.strictObject({ workdays: z.int(), drafted: z.int(), polished: z.int() }),
  /** The items not dropped, as listWorkItems orders them. */
  items: z.array(CycleItem),
})
export type Cycle = z.infer<typeof Cycle>

/** What the shell can show in Finder, by name: the page names one, and never says a path (docs/settings.md §1). */
export const REVEALABLE = ["book", "backups", "logs"] as const
export const Revealable = z.enum(REVEALABLE)
export type Revealable = z.infer<typeof Revealable>
/** This app and where it keeps the book, as the settings' About says: fitz's version, the Claude Code it runs (null when
 *  that cannot be read), the book's file, its backups' folder, the shell's log (null with no shell), and whether there
 *  is a shell to show them in Finder. */
export const About = z.strictObject({ version: z.string(), claudeCode: z.string().nullable(), book: z.string(), backups: z.string(), logs: z.string().nullable(), reveal: z.boolean() })
export type About = z.infer<typeof About>

/** The window's theme, as chosen in View ▸ Appearance or in the settings: the Mac's own, or one of them always. The
 *  shell's to keep and apply (electron/window-state.ts); the page asks for it to be changed (docs/settings.md §2.1). */
export const THEMES = ["system", "light", "dark"] as const
export const Theme = z.enum(THEMES)
export type Theme = z.infer<typeof Theme>

export const ClaudeAuth = z.strictObject({ loggedIn: z.boolean(), method: z.string() })
export type ClaudeAuth = z.infer<typeof ClaudeAuth>

/** The two stages of the work: checking the source against the scan, and translating it. */
export const STAGES = ["review", "translate"] as const
export type Stage = (typeof STAGES)[number]
/** What the middle of the window shows: the chapter, or in its place the glossary or the conversation with Claude. */
export const MIDDLES = ["chapter", "glossary", "chat"] as const
export type Middle = (typeof MIDDLES)[number]

/** What the book's side of the window shows, kept whole: the paragraph belongs to the chapter. */
export const View = z.strictObject({
  stage: z.enum(STAGES),
  chapterId: z.int(),
  middle: z.enum(MIDDLES),
  /** The paragraph the translator was at: in review the one chosen, in translation the first on screen. */
  segmentId: z.int().nullable(),
})
export type View = z.infer<typeof View>

/** The most of what is being written and not yet sent or saved that is kept: five times what one message to Claude may be. */
export const DRAFT_MAX = 100_000
/** The most of the words a note is being written at that is kept, to say where it is. */
export const DRAFT_WORDS_MAX = 1000
/** Kept by a note's or a paragraph's id. */
const ById = z.string().regex(/^[1-9]\d*$/)

/** How the window is laid out and where the translator was, as the app keeps them between launches: the app's own,
 *  not the book's (server/settings.ts, docs/view-state.md). Each is null while it was never set. */
export const Settings = z.strictObject({
  /** How wide Claude's panel was dragged, in pixels. */
  claudeWidth: z.int().min(1).max(10_000).nullable(),
  claudeOpen: z.boolean().nullable(),
  sidebarOpen: z.boolean().nullable(),
  /** How much of the review screen's width the scan takes, in percent; 0 when it was folded away. */
  scanSize: z.number().min(0).max(100).nullable(),
  view: View.nullable(),
  /** The conversation with Claude opened last. */
  conversationId: z.string().min(1).max(100).nullable(),
  /** What was being written to Claude and not yet sent, in the conversation it was written in. */
  claudeDraft: z.strictObject({ convId: z.string().min(1).max(100), text: z.string().min(1).max(DRAFT_MAX) }).nullable(),
  /** A note's words being written and not yet saved, by the note: and what it said as the writing began, which the save
   *  is made on top of. Empty is something written: an author's note's translation is taken away so. */
  noteDrafts: z.record(ById, z.strictObject({ text: z.string().max(DRAFT_MAX), was: z.string().nullable() })).nullable(),
  /** A translator's note being written at some words and not yet added, by the paragraph. */
  newNoteDrafts: z.record(ById, z.strictObject({ at: Place, words: z.string().max(DRAFT_WORDS_MAX), text: z.string().min(1).max(DRAFT_MAX) })).nullable(),
  /** A term's form filled in and not yet saved — one of the glossary's, or (null) a new one: one form is open at a
   *  time — and what the glossary had of it, which the save is made on top of. */
  termDraft: z.strictObject({ term: z.string().nullable(), values: GlossaryTerm, was: GlossarySeen.nullable() }).nullable(),
  /** The model and effort the translator last chose for a conversation: what a new one starts at (docs/settings.md
   *  §2.2). Kept by the server as they are chosen; one Claude Code moved to on its own is not chosen. */
  lastChoice: Choice.nullable(),
  /** What every new conversation starts at, chosen in the settings; null: the one chosen last. */
  newConversationChoice: Choice.nullable(),
  /** The translator's principles being written in the settings and not yet saved. */
  principlesDraft: z.string().max(PRINCIPLES_MAX).nullable(),
})
export type Settings = z.infer<typeof Settings>

/** A logged change, as undo and redo name it. */
export const Change = z.strictObject({
  id: z.int(),
  name: z.string(),
  /** The paragraphs it touched. */
  segmentIds: z.array(z.int()),
  actor: z.enum(["translator", "agent", "editor"]),
})
export type Change = z.infer<typeof Change>

const none = z.strictObject({})

/** Every request there is: its name, what is sent with it, what comes back. */
/** Tool calls of Claude's, by the ids Claude Code gave them. */
const ToolUseIds = z.array(z.string().regex(/^[\w-]{1,100}$/)).max(1000)
/** The change a tool call of Claude's made, and whether it still stands. */
export const AgentChange = z.strictObject({ toolUseId: z.string(), opId: z.int(), segmentIds: z.array(z.int()), undone: z.boolean() })
export type AgentChange = z.infer<typeof AgentChange>

export const REQUESTS = {
  getBook: { params: none, result: Book },
  listChapters: { params: none, result: z.array(Chapter) },
  listSegments: { params: z.strictObject({ chapterId: z.int() }), result: z.array(Segment) },
  /** The scanned pages in the order of the PDF; `image` is the address of the page's picture on this server. */
  listPages: { params: none, result: z.array(Page) },
  /** Save a paragraph. `expectVersion` is the version the page last saw: if the paragraph changed since, nothing is
   *  written (409) — the translator and Claude both write, and neither overwrites what the other wrote unseen. */
  updateSegment: { params: z.strictObject({ id: z.int(), patch: SegmentPatch, expectVersion: z.int() }), result: Segment },
  /** Keep what is being typed into one side of a paragraph. Saving that side drops it. */
  saveDraft: { params: z.strictObject({ segmentId: z.int(), side: z.enum(SIDES), doc: Doc, baseVersion: z.int() }), result: z.null() },
  dropDraft: { params: z.strictObject({ segmentId: z.int(), side: z.enum(SIDES) }), result: z.null() },
  /** The translator has looked at how a paragraph's source changed under its translation: a change, taken back as any. */
  seenSourceChange: { params: z.strictObject({ id: z.int() }), result: z.null() },
  /** A source change looked at is to be looked at again. */
  reopenSourceChange: { params: z.strictObject({ id: z.int() }), result: z.null() },
  /** What came into the book, open and closed, in the order of the book (docs/triage.md §4). */
  listTriage: { params: none, result: z.array(TriageItem) },
  /** Where the book has these words in its source, and whether each place has the glossary's form for them. */
  usesOf: { params: z.strictObject({ words: z.string().trim().min(1) }), result: Uses },
  /** The translations a paragraph had before the one it has, the last replaced first. */
  earlierTranslations: { params: z.strictObject({ segmentId: z.int() }), result: z.array(EarlierTranslation) },
  /** A proposal as Triage shows it, with what taking it now would write. */
  getProposal: { params: z.strictObject({ id: z.int() }), result: ProposalView },
  /** Take a proposal into the book (docs/proposals.md §4), as it is — laid on the text there now where that changed
   *  since — or as the translator edited it: a translation's document, a note's text, a term's entry. Over what the
   *  translator read: a paragraph at `expectVersion` (a translation, a new note), a note's text or a term's entry `was`;
   *  an edit says which. Written as the translator's. */
  acceptProposal: { params: z.strictObject({ id: z.int(), edited: z.union([Doc, z.string(), TermEntry]).optional(), expectVersion: z.int().optional(), was: z.union([z.string(), TermEntry]).nullable().optional() }), result: z.null() },
  /** Turn a proposal down. It is kept. */
  rejectProposal: { params: z.strictObject({ id: z.int() }), result: z.null() },
  /** Open again a proposal turned down. */
  reopenProposal: { params: z.strictObject({ id: z.int() }), result: z.null() },
  /** Leave something that came into Triage as it is (docs/triage.md §3). */
  keepIssue: { params: KeepIssue, result: z.null() },
  /** Open again something left as it is. */
  reopenIssue: { params: z.strictObject({ id: z.int() }), result: z.null() },
  /** Cut a paragraph at an offset of its source text: it and the new paragraph after it. */
  splitSegment: { params: z.strictObject({ id: z.int(), offset: z.int(), expectVersion: z.int() }), result: z.tuple([Segment, Segment]) },
  /** Join the chapter's next paragraph to this one: the merged paragraph. */
  mergeWithNext: { params: z.strictObject({ id: z.int(), expectVersion: z.int() }), result: Segment },
  /** Put a new paragraph after the one at `afterIdx` (-1: first) — a caption the import left out of a page. */
  insertSegment: { params: z.strictObject({ chapterId: z.int(), afterIdx: z.int(), kind: z.enum(SEGMENT_KINDS), text: z.string(), pageNo: z.int() }), result: Segment },
  /** The book's glossary, by term. */
  listGlossary: { params: none, result: z.array(GlossaryTermInBook) },
  /** Add a term (`was` null) or change one. `was` is what the page last saw of it: if it is not what is there, nothing
   *  is written (409). */
  setGlossaryTerm: { params: z.strictObject({ term: z.string(), ...agreed, was: GlossarySeen.nullable() }), result: GlossaryTerm },
  /** Take a term out of the glossary. Refused (409) when a relation uses it. */
  removeGlossaryTerm: { params: z.strictObject({ term: z.string(), was: GlossarySeen }), result: z.null() },
  /** A chapter's notes, in the order of the text. */
  listNotes: { params: z.strictObject({ chapterId: z.int() }), result: z.array(Note) },
  /** The book's author's notes that are not tied to a paragraph. */
  listUnlinkedNotes: { params: none, result: z.array(Note) },
  /** A translator's note on some words of a translation. */
  addNote: { params: z.strictObject({ segmentId: z.int(), at: Place, body: z.string() }), result: NoteId },
  /** Write a note's words: an author's note's translation (blank: none), or a translator's note, which cannot be blank.
   *  `was` is what the page last saw of them (409 if they are something else now). */
  setNoteBody: { params: z.strictObject({ id: z.int(), body: z.string(), was: z.string().nullable() }), result: NoteId },
  /** Place a note at some words of its paragraph's translation, or (null) nowhere. `was` is the words the page last saw
   *  it placed at. */
  placeNote: { params: z.strictObject({ id: z.int(), at: Place.nullable(), was: z.string().nullable() }), result: NoteId },
  /** Take a translator's note away. */
  deleteNote: { params: z.strictObject({ id: z.int(), was: z.string() }), result: z.null() },
  /** Tie an author's note to its paragraph. Refused (409) when it is tied already. */
  linkNote: { params: z.strictObject({ id: z.int(), segmentId: z.int() }), result: NoteId },
  /** A chapter's memos, in the order of the text. */
  listMemos: { params: z.strictObject({ chapterId: z.int() }), result: z.array(Memo) },
  /** A memo on some words of a paragraph's source or translation. */
  addMemo: { params: z.strictObject({ segmentId: z.int(), side: z.enum(["source", "target"]), at: Place, body: z.string(), kind: MemoKind, external: z.boolean() }), result: NoteId },
  /** Change a memo: its words (never blank), its kind, whether it is done, whether it leaves the app. What is not given
   *  stays. `was` is what the page last saw of its words, when it changes them (409 if they are something else now). */
  setMemo: { params: z.strictObject({ id: z.int(), body: z.string().optional(), kind: MemoKind.optional(), done: z.boolean().optional(), external: z.boolean().optional(), was: z.string().optional() }), result: NoteId },
  /** Take a memo away. */
  deleteMemo: { params: z.strictObject({ id: z.int(), was: z.string() }), result: z.null() },
  /** Whether Claude Code is signed in, as it says itself; null when it cannot be told (nothing is held back then). */
  claudeAuth: { params: none, result: ClaudeAuth.nullable() },
  /** Open Claude Code's own sign-in, in Terminal, for the translator to go through. The app sees no credential. */
  signInToClaude: { params: none, result: z.null() },
  /** The translator's principles, as the book keeps them, and the app's own. */
  getPrinciples: { params: none, result: Principles },
  /** Keep the translator's principles in the book; null: none kept, the app's own stand again. Not a change of the
   *  book's text: ⌘Z does not take it back. */
  setPrinciples: { params: z.strictObject({ text: z.string().max(PRINCIPLES_MAX).nullable() }), result: Principles },
  /** What the book lets Claude do (docs/proposals.md §3). A rule the book holds that is not as it may be is read as set to none. */
  getAiRules: { params: none, result: AiRules },
  /** Set some of the book's rules; what is not given stays. A change of the book: logged, and ⌘Z takes it back. The rules
   *  as they now are. */
  setAiRules: { params: AiRules.partial(), result: AiRules },
  /** The book's schedule. A value the book holds that is not as it may be is read as not set. */
  getSchedule: { params: none, result: Schedule },
  /** Change the book's schedule: what is not given stays; a deadline of null takes it away. A change of the book: ⌘Z
   *  takes it back. The schedule as it now is. */
  setSchedule: { params: Schedule.partial(), result: Schedule },
  /** What the Cycle shows: the plan held against what is done, today in Korea. */
  getCycle: { params: none, result: Cycle },
  /** The book's work items: by week, the weeks in order and then those in none, each week by its order. */
  listWorkItems: { params: none, result: z.array(WorkItem) },
  /** A work item for a chapter, from a paragraph on (null: from its beginning), in a week or in none; last in it unless
   *  an order is given. Refused (409) where another of its chapter and kind, not dropped, starts there already. */
  addWorkItem: { params: z.strictObject({ kind: z.enum(WORK_KINDS), chapterId: z.int(), startId: z.int().nullable(), week: Week.nullable(), ord: z.number().optional() }), result: WorkItem },
  /** Move a work item's cut point, week or order; what is not given stays. Into another week, last in it unless an order
   *  is given. */
  setWorkItem: { params: z.strictObject({ id: z.int(), startId: z.int().nullable().optional(), week: Week.nullable().optional(), ord: z.number().optional() }), result: WorkItem },
  /** Take an open work item out of the plan. It is kept, dropped. */
  dropWorkItem: { params: z.strictObject({ id: z.int() }), result: WorkItem },
  /** Say a chapter's guide is finished. Only a guide: a draft or a polish is done when its paragraphs are. */
  finishWorkItem: { params: z.strictObject({ id: z.int() }), result: WorkItem },
  /** Open a finished or dropped work item again. */
  reopenWorkItem: { params: z.strictObject({ id: z.int() }), result: WorkItem },
  /** This app, and where it keeps the book. */
  about: { params: none, result: About },
  /** Have the shell show one of the book's places in Finder. Answered once it is asked. Refused (409) when there is no
   *  shell. */
  reveal: { params: z.strictObject({ what: Revealable }), result: z.null() },
  /** The window's theme; null when there is no shell to change it (the server run alone): the Mac's own is followed. */
  getTheme: { params: none, result: Theme.nullable() },
  /** Have the shell change the window's theme. Answered once it is asked: every page hears the theme it changed to over
   *  the live channel. Refused (409) when there is no shell. */
  setTheme: { params: z.strictObject({ theme: Theme }), result: z.null() },
  /** The app's settings. */
  getSettings: { params: none, result: Settings },
  /** Keep some of the settings: what is not named stays as it was. Not a change of the book: ⌘Z does not take it back. */
  saveSettings: { params: Settings.partial(), result: Settings },
  /** Take back the translator's last change still standing; null when there is none. Refused (409) when a later change touched the same thing. */
  undo: { params: none, result: Change.nullable() },
  /** Do again the translator's change taken back last; null when there is none. */
  redo: { params: none, result: Change.nullable() },
  /** Something to tell readers of some words of a paragraph's source, into the wiki's inbox (docs/wiki-inbox.md): to be
   *  taken into the wiki or left out when the chapter is polished. Its line may be blank. */
  addInboxNote: { params: z.strictObject({ segmentId: z.int(), at: Place, body: z.string() }), result: NoteId },
  /** Leave something in the wiki's inbox out: dropped, or the same as what the wiki has already. It is kept, left out. */
  dropInbox: { params: z.strictObject({ id: z.int(), resolution: z.enum(["dropped", "duplicate"]) }), result: NoteId },
  /** Put something left out of the wiki's inbox back in. */
  reopenInbox: { params: z.strictObject({ id: z.int() }), result: NoteId },
  /** Where something waiting in the wiki's inbox may be taken: the entries it is of — whose glossary terms are in the
   *  words chosen, that Claude's fact is about, of a source's fact — and their facts, a source's own fact first. */
  matchInbox: { params: z.strictObject({ id: z.int() }), result: z.strictObject({ entryIds: z.array(z.int()), factIds: z.array(z.int()) }) },
  /** Take something waiting in the wiki's inbox into the wiki, as one change (docs/wiki-inbox.md §3): into a fact there,
   *  its evidence added; as a new fact about an entry there; or as a new entry and a new fact. The fact it went into. */
  takeInbox: { params: z.strictObject({ id: z.int(), into: TakeInto }), result: z.strictObject({ id: z.int(), factId: z.int() }) },
  /** The book's wiki as it is kept: entries, facts and sources, and its inbox, open and closed, by chapter (shared/wiki.ts). */
  getWiki: { params: none, result: KeptWiki },
  /** The version each of these paragraphs is at, by id; one that is not there any more has none. What a verdict on
   *  Claude's writes is held against: it says when it checked another version (shared/checks.ts). */
  segmentVersions: { params: z.strictObject({ ids: z.array(z.int()).max(1000) }), result: z.record(z.string(), z.int()) },
  /** The changes these tool calls of Claude's made, oldest first. A call that changed nothing has none. */
  agentChanges: { params: z.strictObject({ toolUseIds: ToolUseIds }), result: z.array(AgentChange) },
  /** Take back the changes these tool calls of Claude's made — a conversation's, from a chosen turn on — newest first,
   *  as one step: the changes taken back. Refused (409), none taken back, when a later change that is not among them
   *  touched the same thing. */
  undoAgent: { params: z.strictObject({ toolUseIds: ToolUseIds }), result: z.array(Change) },
} as const

export type RequestName = keyof typeof REQUESTS
export type Params<N extends RequestName> = z.infer<(typeof REQUESTS)[N]["params"]>
export type Result<N extends RequestName> = z.infer<(typeof REQUESTS)[N]["result"]>

export const isRequestName = (name: string): name is RequestName => Object.hasOwn(REQUESTS, name)

/** The first thing the page says to the server, and what it hears back. A page of another protocol is refused (409). */
export const HelloParams = z.strictObject({ protocol: z.int() })
export const Hello = z.strictObject({
  protocol: z.int(),
  /** New each time the server starts: what the page holds from another boot is thrown away. */
  bootId: z.string().min(1),
  /** Counts the book's changes within a boot. Nothing writes yet, so it stays 0. */
  revision: z.int(),
})
export type Hello = z.infer<typeof Hello>

/** What a request that failed gets back. */
export const ErrorBody = z.strictObject({ error: z.string() })
export type ErrorBody = z.infer<typeof ErrorBody>
