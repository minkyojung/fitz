// Triage (docs/triage.md): what came into the book is read where it is, in the order of the book, and is gone once what
// it points to is fixed; what the translator leaves as it is is kept by a command, logged, opened again and taken back
// exactly — a check's only at the version it was found at; what is no longer as it was read, or no way between states,
// is refused; a check left as it is goes with its paragraph, an author's note's is the note's own. Its evidence: where
// else the book has the words, judged as the checks judge them, and the translations a paragraph had.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { REQUESTS, type TriageItem } from "../shared/protocol.ts"
import { checkWrite } from "./agent/checks.ts"
import { changeTitle, openBook, RequestError } from "./book.ts"
import { openWriter } from "./commands.ts"
import { newBook } from "./testing.ts"

const docOf = (text: string) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
const refusedWith = (status: number) => (e: unknown) => e instanceof RequestError && e.status === status

describe("Triage", () => {
  let dir: string
  let n = 0
  const open: { close: () => void }[] = []
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-triage-")) })
  after(() => {
    for (const o of open) o.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const fixture = async () => {
    // chapter 1: ¶1–¶3, translated. Note 37 is an author's with no place, 38 an author's tied to ¶1, 39 the translator's.
    const path = await newBook(join(dir, `book-${n++}.db`), (db) => {
      db.exec("INSERT INTO chapter(id, book_id, idx, title) VALUES (1, 1, 0, 'One')")
      const segment = db.prepare("INSERT INTO segment(id, chapter_id, idx, page_start, page_end, source_doc, source_text, target_doc, target_text, status) VALUES (?, 1, ?, 1, 1, ?, ?, ?, ?, 'draft')")
      ;["The inspector came.", "He saw the pier.", "Night fell."].forEach((text, i) => segment.run(i + 1, i, docOf(text), text, docOf(`번역 ${i + 1}`), `번역 ${i + 1}`))
      db.exec(`INSERT INTO note(id, segment_id, kind, body_source, anchored) VALUES (37, 2, 'author', 'See the port records.', 0), (38, 1, 'author', 'A man of the yard.', 1);
        INSERT INTO note(id, segment_id, kind, body_target, anchored) VALUES (39, 3, 'translator', '역주', 1)`)
    })
    const writer = openWriter(path)
    const book = openBook(path)
    const sql = new DatabaseSync(path)
    open.push(writer, book, sql)
    const rows = () => sql.prepare("SELECT * FROM issue ORDER BY id").all().map((r) => ({ ...r }))
    const ops = () => sql.prepare("SELECT name, segment_ids FROM ops ORDER BY id").all().map((r) => ({ ...r }))
    const version = (id: number) => Number(sql.prepare("SELECT version FROM segment WHERE id = ?").get(id)?.version)
    const refused = (status: number, name: string, params: Record<string, unknown>) => assert.throws(() => writer.execute(name, params), refusedWith(status), `${name} ${JSON.stringify(params)}`)
    return { writer, book, sql, rows, ops, version, refused }
  }
  /** A turn's verdict, as the app keeps it: what each check found, the last the verdict, at the versions given. */
  const verdict = (sql: DatabaseSync, checks: unknown) =>
    sql.prepare("INSERT INTO agent_turn(session_id, user_uuid, reason, checks) VALUES ('s', ?, 'completed', ?)").run(`u${Math.random()}`, typeof checks === "string" ? checks : JSON.stringify(checks))
  const term = (segmentId: number) => ({ segmentId, kind: "term", term: "inspector", forms: ["감찰관"] })
  /** The list as a line each: key, state, resolution, and what the screen sends back with it. */
  const listed = (items: TriageItem[]) => items.map((i) => [i.key, i.state, i.resolution, i.issueId === null ? null : "issue"].filter((v) => v !== null).join(" "))

  test("what came into the book is read where it is, in the order of the book: a source changed, an author's note with no place, what the last check of a turn found at the paragraph's version now", async () => {
    const { book, sql, version } = await fixture()
    sql.exec(`INSERT INTO source_before(segment_id, source_text, flagged) VALUES (2, 'He has seen the pier.', 1), (3, 'Night falls.', 0)`)
    const [v1, v3] = [version(1), version(3)]
    const lost = { segmentId: 3, kind: "note", noteId: 39, noteKind: "translator", quote: "역주" }
    verdict(sql, { checked: [1, 3], rounds: [[term(1), lost], [term(1), lost]], versions: { 1: v1, 3: v3 } })
    // the same found again in another turn is one; what was sent back but not in the verdict is not there
    verdict(sql, { checked: [1], rounds: [[{ ...term(1), term: "pier" }], [term(1)]], versions: { 1: v1 } })
    // what cannot be said to stand: a verdict from before versions, one at another version, one that could not check,
    // one that cannot be read
    verdict(sql, { checked: [2], rounds: [[term(2)]] })
    verdict(sql, { checked: [3], rounds: [[term(3)]], versions: { 3: v3 - 1 } })
    verdict(sql, { checked: [2], rounds: [[term(2)]], versions: { 2: version(2) }, error: "the turn ended before it could be checked" })
    verdict(sql, "not a verdict")

    const items = book.triage()
    assert.deepEqual(listed(items), ["check:1:term:inspector open", "source:2 open", "note:37 open", "check:3:note:39 open"])
    assert.deepEqual(items.map((i) => [i.kind, i.segmentId, i.chapterId, i.title, i.words, i.ref, i.version, i.at === null]), [
      ["check", 1, 1, "inspector: the translation has none of 감찰관", "inspector", "term:inspector", v1, true],
      ["source", 2, 1, "has seen → saw", null, null, null, true],
      ["note", 2, 1, "Author's note 37 has no place: “See the port records.”", null, "note:37", null, false],
      ["check", 3, 1, "Translator's note 39 lost the words it was at: “역주”", null, "note:39", v3, true],
    ])
  })

  test("what came in is gone once what it points to is fixed, and is closed from the list; a check left as it is is open again once the same is found in the paragraph changed", async () => {
    const { writer, book, sql, version } = await fixture()
    sql.exec("INSERT INTO source_before(segment_id, source_text, flagged) VALUES (2, 'He has seen the pier.', 1)")
    verdict(sql, { checked: [1], rounds: [[term(1)]], versions: { 1: version(1) } })
    assert.deepEqual(listed(book.triage()), ["check:1:term:inspector open", "source:2 open", "note:37 open"])

    // closed from the list: looked at, left as it is
    writer.execute("seeSourceChange", { segmentId: 2 })
    writer.execute("keepIssue", { kind: "note", ref: "note:37" })
    writer.execute("keepIssue", { kind: "check", segmentId: 1, ref: "term:inspector", version: version(1) })
    const closed = book.triage()
    assert.deepEqual(listed(closed), ["check:1:term:inspector canceled kept issue", "source:2 done seen", "note:37 canceled kept issue"])
    assert.ok(closed.every((i) => typeof i.closedAt === "string"))
    // opened again, open; taken back, as it was
    writer.execute("reopenIssue", { id: closed[2]!.issueId! })
    assert.equal(listed(book.triage())[2], "note:37 open")
    writer.undo()
    assert.equal(listed(book.triage())[2], "note:37 canceled kept issue")

    // the paragraph changed: its check is gone, left as it is or not; found again in it as it is now, it is open again
    writer.execute("updateSegment", { id: 1, targetDoc: JSON.parse(docOf("감독관이 왔다.")) })
    assert.deepEqual(listed(book.triage()), ["source:2 done seen", "note:37 canceled kept issue"])
    verdict(sql, { checked: [1], rounds: [[term(1)]], versions: { 1: version(1) } })
    assert.deepEqual(listed(book.triage())[0], "check:1:term:inspector open")
    writer.execute("keepIssue", { kind: "check", segmentId: 1, ref: "term:inspector", version: version(1) })
    assert.deepEqual(listed(book.triage())[0], "check:1:term:inspector canceled kept issue")

    // the note given its place is gone, left as it is or not
    writer.execute("setNoteAnchor", { noteId: 37, segmentId: 2, anchored: true })
    assert.deepEqual(listed(book.triage()), ["check:1:term:inspector canceled kept issue", "source:2 done seen"])
  })

  test("a proposal comes in at its paragraph — a note's where the note is — open, taken or turned down; read, it says what taking it now writes, as the taking writes it", async () => {
    const { writer, book, version } = await fixture()
    const CLAUDE = { actor: "agent", toolUseId: "t1", conversationId: "c1", model: "claude-test" } as const
    const propose = (params: Record<string, unknown>) => (writer.execute("propose", { origin: "chat", ...params }, CLAUDE) as { id: number }).id
    const text = (s: string) => JSON.parse(docOf(s)) as unknown
    writer.execute("updateSegment", { id: 1, targetDoc: text("감독관이 왔다.") })
    writer.execute("updateSegment", { id: 2, targetDoc: null })
    const word = propose({ target: "translation", segmentId: 1, expectVersion: version(1), after: text("감찰관이 왔다."), why: "The glossary has 감찰관." })
    const draft = propose({ target: "translation", segmentId: 2, expectVersion: version(2), after: text("그는 부두를 보았다.") })
    const mine = propose({ target: "note", noteId: 39, was: "역주", after: "새 역주" })
    const authors = propose({ target: "note", noteId: 38, was: null, after: "기록을 보라." })
    const other = propose({ target: "translation", segmentId: 3, expectVersion: version(3), after: text("번역 셋") })

    // in the order of the book: in a paragraph after what else came in, by when it was proposed
    const items = book.triage()
    assert.deepEqual(listed(items), [`proposal:${word} open`, `proposal:${authors} open`, "note:37 open", `proposal:${draft} open`, `proposal:${mine} open`, `proposal:${other} open`])
    assert.deepEqual(items.filter((i) => i.kind === "proposal").map((i) => [i.segmentId, i.title, i.proposalId, typeof i.at]), [
      [1, "감독관이 → 감찰관이", word, "string"], [1, "Note 38: 기록을 보라.", authors, "string"], [2, "Draft: 그는 부두를 보았다.", draft, "string"],
      [3, "Note 39: 역주 → 새 역주", mine, "string"], [3, "3 → 셋", other, "string"],
    ])

    // read: who proposed it, why, the texts; taken now, as it was proposed
    const seen = book.proposal(word)
    assert.deepEqual({ ...seen, createdAt: typeof seen.createdAt }, {
      id: word, target: "translation", segmentId: 1, chapterId: 1, noteId: null, term: null, origin: "chat", by: "agent", model: "claude-test", conversationId: "c1",
      why: "The glossary has 감찰관.", quote: null, before: "감독관이 왔다.", after: "감찰관이 왔다.", now: "감독관이 왔다.", baseVersion: seen.baseVersion,
      state: "open", resolution: null, createdAt: "string", closedAt: null, outcome: "clean", result: "감찰관이 왔다.", findings: [],
    })
    // the translation changed since, in other words: laid on it — and that is what the taking writes
    writer.execute("updateSegment", { id: 1, targetDoc: text("감독관이 문 앞에 왔다.") })
    const merged = book.proposal(word)
    assert.deepEqual([merged.now, merged.outcome, merged.result], ["감독관이 문 앞에 왔다.", "merged", "감찰관이 문 앞에 왔다."])
    writer.execute("acceptProposal", { id: word, expectVersion: version(1) })
    assert.equal(book.getSegments([1])[0]!.targetText, merged.result)
    // changed since in the words it changes: nothing until it is edited
    writer.execute("updateSegment", { id: 3, targetDoc: text("번역 넷") })
    assert.deepEqual([book.proposal(other).outcome, book.proposal(other).result], ["conflict", null])
    assert.deepEqual([book.proposal(authors).outcome, book.proposal(authors).result], ["clean", "기록을 보라."])

    // taken and turned down, they are there closed; closed, nothing is worked out
    writer.execute("rejectProposal", { id: draft })
    assert.deepEqual(listed(book.triage()).filter((l) => l.startsWith("proposal")), [`proposal:${word} done accepted`, `proposal:${authors} open`, `proposal:${draft} canceled rejected`, `proposal:${mine} open`, `proposal:${other} open`])
    assert.deepEqual([book.proposal(draft).outcome, book.proposal(word).outcome, typeof book.proposal(word).closedAt], [null, null, "string"])
    // a translator's note taken away: its proposal is of no paragraph, and is not listed
    writer.execute("deleteNote", { id: 39 })
    assert.equal(book.triage().some((i) => i.proposalId === mine), false)
    assert.deepEqual([book.proposal(mine).segmentId, book.proposal(mine).now, book.proposal(mine).outcome], [null, null, null])
    assert.throws(() => book.proposal(99), refusedWith(404))
  })

  test("a translation proposed says what taking it now would make wrong, as Claude's turns are checked; taken, the check of what it did says the same", async () => {
    const { writer, book, sql, version } = await fixture()
    const CLAUDE = { actor: "agent", toolUseId: "t1", conversationId: "c1", model: "claude-test" } as const
    const propose = (params: Record<string, unknown>) => (writer.execute("propose", { origin: "chat", ...params }, CLAUDE) as { id: number }).id
    const text = (s: string) => JSON.parse(docOf(s)) as unknown
    sql.exec("INSERT INTO glossary(book_id, term, translation, aliases, kind) VALUES (1, 'inspector', '감찰관', '', 'person')")
    writer.execute("updateSegment", { id: 1, targetDoc: text("감찰관이 왔다.") })
    const { id: noteId } = writer.execute("addNote", { segmentId: 1, at: { start: 5, end: 7, expectVersion: version(1) }, body: "역주" }) as { id: number }
    const at = version(1)
    const term = propose({ target: "translation", segmentId: 1, expectVersion: at, after: text("감독관이 왔다.") })
    const place = propose({ target: "translation", segmentId: 1, expectVersion: at, after: text("감찰관이 도착했다.") })
    const fine = propose({ target: "translation", segmentId: 1, expectVersion: at, after: text("감찰관이 마침내 왔다.") })
    const note = propose({ target: "note", noteId, was: "역주", after: "새 역주" })

    const found = book.proposal(term).findings
    assert.deepEqual(found, [{ segmentId: 1, kind: "term", term: "inspector", forms: ["감찰관"] }])
    assert.deepEqual(book.proposal(place).findings, [{ segmentId: 1, kind: "note", noteId, noteKind: "translator", quote: "왔다" }])
    assert.deepEqual(book.proposal(fine).findings, [])
    // nothing to check: a note's text
    assert.equal(book.proposal(note).findings, null)

    // taken, the check of the change it made says what the proposal said
    writer.execute("acceptProposal", { id: term, expectVersion: version(1) })
    assert.deepEqual(checkWrite(book, 1, "감찰관이 왔다.", String(book.getSegments([1])[0]!.targetText)), found)
    // closed, nothing is worked out; laid on the text changed since, what it would write now is what is checked
    assert.equal(book.proposal(term).findings, null)
    assert.deepEqual([book.proposal(place).outcome, book.proposal(place).result, book.proposal(place).findings], ["merged", "감독관이 도착했다.", [{ segmentId: 1, kind: "note", noteId, noteKind: "translator", quote: "왔다" }]])
    // changed where it changes: nothing to check
    writer.execute("updateSegment", { id: 1, targetDoc: text("감독관이 들어왔다.") })
    assert.deepEqual([book.proposal(place).outcome, book.proposal(place).findings], ["conflict", null])
  })

  test("a glossary term proposed is of no paragraph, and comes before the book's; a new note, at its paragraph; read, each says what taking it now does", async () => {
    const { writer, book, sql, version } = await fixture()
    const CLAUDE = { actor: "agent", toolUseId: "t1", conversationId: "c1", model: "claude-test" } as const
    const propose = (params: Record<string, unknown>) => (writer.execute("propose", { origin: "chat", ...params }, CLAUDE) as { id: number }).id
    const text = (s: string) => JSON.parse(docOf(s)) as unknown
    sql.exec("INSERT INTO glossary(book_id, term, translation, aliases, kind) VALUES (1, 'inspector', '감찰관', '검사관', 'person')")
    writer.execute("updateSegment", { id: 3, targetDoc: text("밤이 왔다. 등불이 켜졌다.") })
    const note = propose({ target: "new_note", segmentId: 3, expectVersion: version(3), quote: "등불", after: "가스등이었다.\n1912년까지." })
    const term = propose({ target: "term", term: "inspector", was: { translation: "감찰관", aliases: "검사관", kind: "person" }, after: { translation: "감독관", aliases: "검사관", kind: "person" } })
    const fresh = propose({ target: "term", term: "harbour", was: null, after: { translation: "항구", aliases: "", kind: "other" } })

    const items = book.triage()
    assert.deepEqual(items.filter((i) => i.kind === "proposal").map((i) => [i.proposalId, i.segmentId, i.chapterId, i.title]), [
      [term, null, null, "inspector: 감찰관, 검사관 · person → 감독관, 검사관 · person"],
      [fresh, null, null, "harbour: 항구 (new)"],
      [note, 3, 1, "New note at “등불”: 가스등이었다."],
    ])
    assert.equal(items[0]!.proposalId, term, "before the book's")

    // a new note: at its words as they were; the translation changed elsewhere, at them still; gone, nowhere
    const seen = book.proposal(note)
    assert.deepEqual([seen.target, seen.quote, seen.before, seen.after, seen.now, seen.outcome, seen.result], ["new_note", "등불", "밤이 왔다. 등불이 켜졌다.", "가스등이었다.\n1912년까지.", "밤이 왔다. 등불이 켜졌다.", "clean", "가스등이었다.\n1912년까지."])
    writer.execute("updateSegment", { id: 3, targetDoc: text("밤이 깊었다. 등불이 켜졌다.") })
    assert.deepEqual([book.proposal(note).outcome, book.proposal(note).result], ["merged", "가스등이었다.\n1912년까지."])
    writer.execute("updateSegment", { id: 3, targetDoc: text("밤이 깊었다. 가스등이 켜졌다.") })
    assert.deepEqual([book.proposal(note).outcome, book.proposal(note).result], ["conflict", null])

    // a term: over its entry as it was, or not at all
    const terms = book.proposal(term)
    assert.deepEqual([terms.term, terms.segmentId, terms.before, terms.after, terms.now, terms.outcome, terms.result], ["inspector", null, "감찰관, 검사관 · person", "감독관, 검사관 · person", "감찰관, 검사관 · person", "clean", "감독관, 검사관 · person"])
    assert.deepEqual([book.proposal(fresh).before, book.proposal(fresh).now, book.proposal(fresh).outcome], [null, null, "clean"])
    writer.execute("setGlossaryTerm", { bookId: 1, term: "inspector", translation: "감시관", aliases: "", kind: "person" })
    assert.deepEqual([book.proposal(term).now, book.proposal(term).outcome, book.proposal(term).result], ["감시관 · person", "conflict", null])
    // what it says is what the taking does
    writer.execute("acceptProposal", { id: fresh })
    assert.deepEqual({ ...sql.prepare("SELECT translation, aliases, kind FROM glossary WHERE term = 'harbour'").get() }, { translation: "항구", aliases: "", kind: "other" })
    assert.throws(() => writer.execute("acceptProposal", { id: term }), refusedWith(409))
    assert.throws(() => writer.execute("acceptProposal", { id: note }), refusedWith(409))
  })

  test("where the book has some words: found as the checks find a term, in the order of the book; each place judged by the glossary's forms as the checks judge it, or not at all", async () => {
    const { writer, book, sql } = await fixture()
    sql.exec(`INSERT INTO chapter(id, book_id, idx, title) VALUES (2, 1, 1, 'Two');
      INSERT INTO glossary(book_id, term, translation, aliases) VALUES (1, 'inspector', '감찰관', '감찰'), (1, 'pier', '', '부두')`)
    const add = sql.prepare("INSERT INTO segment(id, chapter_id, idx, page_start, page_end, source_doc, source_text, target_doc, target_text, status) VALUES (?, ?, ?, 1, 1, ?, ?, ?, ?, ?)")
    for (const [id, chapter, idx, source, target] of [
      [4, 2, 0, "Inspectors waited by the INSPECTOR's door.", "감찰관들이 문 앞에서 기다렸다."],
      [5, 2, 1, "The inspectorate met.", "감찰관회가 모였다."],
      [6, 2, 2, "An inspector's hat.", null],
      [7, 1, 3, "Then the inspector left.", "감찰이 떠났다."],
      [8, 1, 4, "The inspector stayed.", " "],
    ] as const) add.run(id, chapter, idx, docOf(source), source, target === null ? null : docOf(target), target, target === null ? "untranslated" : "draft")

    const uses = book.usesOf("INSPECTOR")
    assert.deepEqual([uses.words, uses.forms], ["INSPECTOR", ["감찰관", "감찰"]])
    // not the inspectorate; a translation with none, or none yet, is not judged
    assert.deepEqual(uses.places.map((p) => [p.segmentId, p.chapterId, p.target, p.asGlossary]), [
      [1, 1, "번역 1", false], [7, 1, "감찰이 떠났다.", true], [8, 1, " ", null], [4, 2, "감찰관들이 문 앞에서 기다렸다.", true], [6, 2, null, null],
    ])
    assert.equal(uses.places[0]!.source, "The inspector came.")
    // words the glossary has no agreed form for, or none at all: the places, unjudged
    assert.deepEqual(book.usesOf("pier"), { words: "pier", forms: [], places: [{ segmentId: 2, chapterId: 1, source: "He saw the pier.", target: "번역 2", asGlossary: null }] })
    assert.deepEqual(book.usesOf("night").places.map((p) => [p.segmentId, p.asGlossary]), [[3, null]])
    assert.deepEqual(book.usesOf("harbour").places, [])
    // asked for nothing, it is refused
    assert.equal(REQUESTS.usesOf.params.safeParse({ words: "  " }).success, false)
    // the paragraph translated again as the glossary has it is judged so at once
    writer.execute("updateSegment", { id: 1, targetDoc: JSON.parse(docOf("감찰관이 왔다.")) })
    assert.equal(book.usesOf("inspector").places[0]!.asGlossary, true)
  })

  test("the translations a paragraph had, the last replaced first; a time with none is none of them", async () => {
    const { writer, book } = await fixture()
    writer.execute("updateSegment", { id: 1, targetDoc: JSON.parse(docOf("첫 고침")) })
    writer.execute("updateSegment", { id: 1, targetDoc: JSON.parse(docOf("둘째 고침")) })
    writer.execute("updateSegment", { id: 2, targetDoc: null })
    writer.execute("updateSegment", { id: 2, targetDoc: JSON.parse(docOf("다시 번역")) })
    const earlier = book.earlierTranslations(1)
    assert.deepEqual(earlier.map((e) => e.text), ["첫 고침", "번역 1"])
    assert.ok(earlier.every((e) => /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(e.replacedAt)))
    assert.deepEqual(book.earlierTranslations(2).map((e) => e.text), ["번역 2"])
    assert.deepEqual(book.earlierTranslations(3), [])
    assert.throws(() => book.earlierTranslations(99), refusedWith(404))
  })

  test("a source's change is told in a line: each change as it was → as it is, words only put in or taken out with the words beside them", () => {
    assert.equal(changeTitle("He has forty men.", "He had forty men."), "has → had")
    assert.equal(changeTitle("Nobody remembered who first hung fish there.", "Nobody remembered who had first hung the fish there."), "who first → who had first · hung fish → hung the fish")
    assert.equal(changeTitle("She wrote in pencil, for the damp.", "She wrote in pencil."), "pencil, for the damp. → pencil.")
    assert.equal(changeTitle("The same  words.", "The same words."), "The source changed since this was translated")
  })

  test("something left as it is is kept by a command, opened again and left again; what is no way between them is refused; all of it is taken back and done again exactly", async () => {
    const { writer, rows, ops, version, refused } = await fixture()
    // an author's note with no place: kept of no paragraph, at no version
    assert.equal(writer.execute("keepIssue", { kind: "note", ref: "note:37" }), null)
    const [note] = rows()
    assert.deepEqual({ ...note, closed_at: typeof note!.closed_at, created_at: typeof note!.created_at }, { id: 1, kind: "note", segment_id: null, ref: "note:37", version: null, state: "canceled", resolution: "kept", closed_at: "string", created_at: "string" })
    refused(400, "keepIssue", { kind: "note", ref: "note:37" })
    // what a check found: kept at the version the paragraph was read at
    const v2 = version(2)
    writer.execute("keepIssue", { kind: "check", segmentId: 2, ref: "term:inspector", version: v2 })
    assert.deepEqual(rows().map((r) => [r.kind, r.segment_id, r.ref, r.version, r.state]), [["note", null, "note:37", null, "canceled"], ["check", 2, "term:inspector", v2, "canceled"]])
    refused(400, "keepIssue", { kind: "check", segmentId: 2, ref: "term:inspector", version: v2 })
    assert.deepEqual(ops(), [{ name: "keepIssue", segment_ids: "[]" }, { name: "keepIssue", segment_ids: "[2]" }])

    // opened again: open, at no version; left again: the same row
    writer.execute("reopenIssue", { id: 2 })
    assert.deepEqual([rows()[1]!.state, rows()[1]!.resolution, rows()[1]!.closed_at, rows()[1]!.version], ["open", null, null, null])
    refused(400, "reopenIssue", { id: 2 })
    writer.execute("keepIssue", { kind: "check", segmentId: 2, ref: "term:inspector", version: v2 })
    assert.deepEqual(rows().map((r) => [r.id, r.state, r.version]), [[1, "canceled", null], [2, "canceled", v2]])
    // the paragraph changed: the same thing found in it again is another, left at its own version; the first stays
    writer.execute("updateSegment", { id: 2, targetDoc: JSON.parse(docOf("번역 둘")) })
    refused(409, "keepIssue", { kind: "check", segmentId: 2, ref: "term:inspector", version: v2 })
    writer.execute("keepIssue", { kind: "check", segmentId: 2, ref: "term:inspector", version: version(2) })
    assert.deepEqual(rows().map((r) => [r.id, r.segment_id, r.version]), [[1, null, null], [2, 2, v2], [3, 2, version(2)]])

    const left = rows()
    while (writer.undo() !== null);
    assert.deepEqual(rows(), [])
    while (writer.redo() !== null);
    assert.deepEqual(rows(), left)
  })

  test("what is sent wrong, or is no longer as it was read, is refused, and nothing changes", async () => {
    const { rows, ops, version, refused } = await fixture()
    const v1 = version(1)
    for (const params of [
      { kind: "note", ref: "term:inspector" },
      { kind: "note", ref: "note:0" },
      { kind: "note", ref: "note:37", segmentId: 2 },
      { kind: "check", segmentId: 1, ref: "inspector", version: v1 },
      { kind: "check", segmentId: 1, ref: "term:", version: v1 },
      { kind: "check", segmentId: 1, ref: "term:inspector" },
      { kind: "memo", ref: "note:37" },
    ]) refused(400, "keepIssue", params)
    // the translator's note never comes into Triage; one tied to a paragraph is no longer there
    refused(400, "keepIssue", { kind: "note", ref: "note:39" })
    refused(409, "keepIssue", { kind: "note", ref: "note:38" })
    refused(404, "keepIssue", { kind: "note", ref: "note:99" })
    refused(404, "keepIssue", { kind: "check", segmentId: 99, ref: "term:inspector", version: v1 })
    refused(409, "keepIssue", { kind: "check", segmentId: 1, ref: "term:inspector", version: v1 - 1 })
    refused(404, "reopenIssue", { id: 1 })
    assert.deepEqual([rows(), ops()], [[], []])
  })

  test("a check left as it is goes with its paragraph through a merge and back; an author's note's is the note's own", async () => {
    const { writer, rows, version } = await fixture()
    writer.execute("keepIssue", { kind: "check", segmentId: 3, ref: "note:39", version: version(3) })
    writer.execute("keepIssue", { kind: "note", ref: "note:37" })
    const where = () => rows().map((r) => [r.ref, r.segment_id])
    writer.execute("mergeWithNext", { id: 2 })
    assert.deepEqual(where(), [["note:39", 2], ["note:37", null]])
    writer.undo()
    assert.deepEqual(where(), [["note:39", 3], ["note:37", null]])
    // a split leaves it on the head, whose version is another now
    writer.execute("splitSegment", { id: 3, offset: 6 })
    assert.deepEqual(where(), [["note:39", 3], ["note:37", null]])
  })
})
