// A request from the page, by its name: what was sent is checked against the protocol first, then it goes to the
// reader or — for a change — to the writer, as the translator's.
import { z } from "zod"

import { REQUESTS, isRequestName, type Params, type RequestName, type Result, type Segment } from "../shared/protocol.ts"
import type { ClaudeAccount } from "./agent/auth.ts"
import { TRANSLATOR_PRINCIPLES } from "./agent/session.ts"
import type { AboutDesk } from "./about.ts"
import type { Appearance } from "./appearance.ts"
import { RequestError, koreanToday, type BookReader } from "./book.ts"
import type { Writer } from "./commands.ts"
import type { SettingsStore } from "./settings.ts"

export interface Library {
  /** Reads; its connection cannot write. */
  book: BookReader
  /** Every change goes through here. */
  writer: Writer
}
/** What the page's requests are answered from: the book, the app's own settings, which are not the book's, Claude
 *  Code's sign-in, the window's theme, which is the shell's, and this app and where it keeps the book. */
export interface Desk extends Library {
  settings: SettingsStore
  claude: ClaudeAccount
  appearance: Appearance
  about: AboutDesk
}

/** The requests answered later: they ask Claude Code, which takes a moment. Every other is answered at once. */
type Later = "claudeAuth" | "signInToClaude"
export type Answer<N extends RequestName> = N extends Later ? Promise<Result<N>> : Result<N>

export function answer<N extends RequestName>(desk: Desk, name: N, params: unknown): Answer<N>
export function answer(desk: Desk, name: string, params: unknown): unknown
export function answer({ book, writer, settings, claude, appearance, about }: Desk, name: string, params: unknown): unknown {
  if (!isRequestName(name)) throw new RequestError(404, `unknown request ${name}`)
  const parsed = REQUESTS[name].params.safeParse(params)
  if (!parsed.success) throw new RequestError(400, `${name}: ${z.prettifyError(parsed.error)}`)
  const sent = <N extends RequestName>(_: N) => parsed.data as Params<N>
  switch (name) {
    case "getBook":
      return book.getBook()
    case "listChapters":
      return book.listChapters()
    case "listSegments":
      return book.listSegments(sent(name).chapterId)
    case "listPages":
      return book.listPages()
    case "updateSegment": {
      const { id, patch, expectVersion } = sent(name)
      const saved = writer.execute("updateSegment", { id, text: patch.sourceText, doc: patch.sourceDoc, kind: patch.kind, verified: patch.verified, targetDoc: patch.targetDoc, status: patch.status, expectVersion }) as Segment
      // a side the translator saved stands in place of what was being typed into it
      const drafts = { ...saved.drafts }
      if (patch.sourceDoc !== undefined || patch.sourceText !== undefined) {
        writer.dropDraft(id, "source")
        drafts.source = null
      }
      if (patch.targetDoc !== undefined) {
        writer.dropDraft(id, "target")
        drafts.target = null
      }
      return { ...saved, drafts }
    }
    case "splitSegment": {
      const { id, offset, expectVersion } = sent(name)
      return writer.execute("splitSegment", { id, offset, expectVersion })
    }
    case "mergeWithNext": {
      const { id, expectVersion } = sent(name)
      return writer.execute("mergeWithNext", { id, expectVersion })
    }
    case "insertSegment":
      return writer.execute("insertSegment", sent(name))
    case "saveDraft": {
      const { segmentId, side, doc, baseVersion } = sent(name)
      writer.saveDraft(segmentId, side, doc, baseVersion)
      return null
    }
    case "dropDraft": {
      const { segmentId, side } = sent(name)
      writer.dropDraft(segmentId, side)
      return null
    }
    case "seenSourceChange":
      return writer.execute("seeSourceChange", { segmentId: sent(name).id })
    case "reopenSourceChange":
      return writer.execute("reopenSourceChange", { segmentId: sent(name).id })
    case "listTriage":
      return book.triage()
    case "usesOf":
      return book.usesOf(sent(name).words)
    case "earlierTranslations":
      return book.earlierTranslations(sent(name).segmentId)
    case "getProposal":
      return book.proposal(sent(name).id)
    case "acceptProposal":
      return writer.execute("acceptProposal", sent(name))
    case "rejectProposal":
      return writer.execute("rejectProposal", sent(name))
    case "reopenProposal":
      return writer.execute("reopenProposal", sent(name))
    case "keepIssue":
      return writer.execute("keepIssue", sent(name))
    case "reopenIssue":
      return writer.execute("reopenIssue", sent(name))
    case "listGlossary":
      return book.glossaryInBook()
    case "setGlossaryTerm":
      return writer.execute("setGlossaryTerm", { bookId: book.getBook().id, ...sent(name) })
    case "removeGlossaryTerm":
      return writer.execute("removeGlossaryWord", { bookId: book.getBook().id, ...sent(name) })
    case "listNotes":
      return book.listNotes(sent(name).chapterId)
    case "listUnlinkedNotes":
      return book.listUnlinkedNotes()
    case "addNote":
      return writer.execute("addNote", sent(name))
    case "setNoteBody": {
      const { id, body, was } = sent(name)
      return writer.execute("setNote", { id, body, was: { body: was } })
    }
    case "placeNote": {
      const { id, at, was } = sent(name)
      return writer.execute("setNote", { id, at, was: { quote: was } })
    }
    case "deleteNote":
      return writer.execute("deleteNote", sent(name))
    case "listMemos":
      return book.listMemos(sent(name).chapterId)
    case "addMemo":
      return writer.execute("addMemo", sent(name))
    case "setMemo":
      return writer.execute("setMemo", sent(name))
    case "deleteMemo":
      return writer.execute("deleteMemo", sent(name))
    case "linkNote": {
      const { id, segmentId } = sent(name)
      return writer.execute("setNoteAnchor", { noteId: id, segmentId, anchored: true })
    }
    case "getPrinciples":
      return { text: book.principles(), standard: TRANSLATOR_PRINCIPLES }
    case "setPrinciples":
      writer.setPrinciples(sent(name).text)
      return { text: book.principles(), standard: TRANSLATOR_PRINCIPLES }
    case "getAiRules":
      return book.aiRules()
    case "setAiRules":
      return writer.execute("setAiRules", sent(name))
    case "getSchedule":
      return book.schedule()
    case "setSchedule":
      return writer.execute("setSchedule", sent(name))
    case "getCycle":
      return book.cycle(koreanToday())
    case "listWorkItems":
      return book.workItems()
    case "addWorkItem":
      return writer.execute("addWorkItem", sent(name))
    case "setWorkItem":
      return writer.execute("setWorkItem", sent(name))
    case "dropWorkItem":
      return writer.execute("dropWorkItem", sent(name))
    case "finishWorkItem":
      return writer.execute("finishWorkItem", sent(name))
    case "reopenWorkItem":
      return writer.execute("reopenWorkItem", sent(name))
    case "about":
      return about.get()
    case "reveal":
      about.reveal(sent(name).what)
      return null
    case "getTheme":
      return appearance.get()
    case "setTheme":
      appearance.choose(sent(name).theme)
      return null
    case "getSettings":
      return settings.get()
    case "saveSettings":
      return settings.save(sent(name))
    case "claudeAuth":
      return claude.auth()
    case "signInToClaude":
      return claude.signIn().then(() => null)
    case "undo":
      return writer.undo()
    case "redo":
      return writer.redo()
    case "addInboxNote":
      return writer.execute("addInboxNote", sent(name))
    case "dropInbox":
      return writer.execute("dropInbox", sent(name))
    case "reopenInbox":
      return writer.execute("reopenInbox", sent(name))
    case "matchInbox":
      return book.matchInbox(sent(name).id)
    case "takeInbox":
      return writer.execute("takeInbox", sent(name))
    case "getWiki":
      return book.getWiki()
    case "segmentVersions":
      return book.segmentVersions(sent(name).ids)
    case "agentChanges":
      return writer.agentChanges(sent(name).toolUseIds)
    case "undoAgent":
      return writer.undoAgent(sent(name).toolUseIds)
    default: {
      // every request in the protocol is answered here: a new one that is not fails to compile
      const unanswered: never = name
      throw new RequestError(404, `unknown request ${String(unanswered)}`)
    }
  }
}
