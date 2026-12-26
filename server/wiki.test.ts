// The book's wiki as the book keeps it (server/wiki.ts, book version 6): written as every change is — logged, taken back,
// done again — and refused where the wiki's rules say it may never be. On the invented book.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { RequestError, openBook } from "./book.ts"
import { openWriter } from "./commands.ts"
import { HOLDING } from "./resync/plan.ts"
import { BELONGING } from "./structure.ts"
import { fixtureBook } from "./agent/fixture-book.ts"

describe("the book's wiki", () => {
  let dir: string
  let n = 0
  const open: { close: () => void }[] = []
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-wiki-")) })
  after(() => {
    for (const o of open) o.close()
    rmSync(dir, { recursive: true, force: true })
  })

  /** The fixture book: ¶3 “Mara kept the ledger. …”, ¶4 “The ledger was wrong in small ways …”, ¶5 the inspector. Its
   *  glossary has “inspector”; here also “Mara” and “ledger”. */
  const library = async () => {
    const path = await fixtureBook(join(dir, `book-${n++}.db`))
    const db = new DatabaseSync(path)
    db.exec("INSERT INTO glossary(book_id, term, translation, kind) VALUES (1, 'Mara', '마라', 'person'), (1, 'ledger', '장부', 'other')")
    db.close()
    const book = openBook(path)
    const writer = openWriter(path)
    const sql = new DatabaseSync(path, { readOnly: true })
    open.push(book, writer, sql)
    const run = (name: string, params: unknown) => writer.execute(name, params) as { id: number } | null
    const refused = (name: string, params: unknown, status: number, why: RegExp) =>
      assert.throws(() => writer.execute(name, params), (e) => e instanceof RequestError && e.status === status && why.test(e.message), `${name} refused ${status}`)
    return { path, book, writer, sql, run, refused }
  }
  const quoted = (segmentId: number, quote: string) => ({ kind: "book" as const, segmentId, quote })

  test("an entry is named by the glossary's terms that point to it; a fact about it is kept whole, as it was written", async () => {
    const { book, run } = await library()
    const mara = run("addEntry", { kind: "person", name: "마라", summary: "항구의 장부를 맡은 사람.", terms: ["Mara"] })!.id
    const fact = run("addFact", { text: "마라는 장부를 맡았다.", entryIds: [mara], evidence: [quoted(3, "Mara kept the ledger.")] })!.id
    assert.deepEqual(book.getWiki(), {
      entries: [{ id: mara, kind: "person", name: "마라", names: ["Mara"], summary: "항구의 장부를 맡은 사람." }],
      // said in chapter 1: the paragraph it quotes is there
      facts: [{ id: fact, text: "마라는 장부를 맡았다.", tags: [], chapter: 1, entryIds: [mara], evidence: [quoted(3, "Mara kept the ledger.")] }],
      sources: [],
      inbox: [],
    })
  })

  test("facts come by when they happened, “about” as if exact, those with no date last; evidence in its order", async () => {
    const { book, run } = await library()
    const calc = { kind: "calc" as const, text: "3 + 2 = 5" }
    run("addFact", { text: "날짜 없음", evidence: [quoted(3, "Mara kept the ledger.")] })
    run("addFact", { text: "1890년", date: "1890", evidence: [calc, quoted(4, "The ledger was wrong")] })
    run("addFact", { text: "1885년 무렵", date: "1885~", evidence: [quoted(5, "the inspector")] })
    const { facts } = book.getWiki()
    assert.deepEqual(facts.map((f) => f.text), ["1885년 무렵", "1890년", "날짜 없음"])
    assert.deepEqual(facts[1]!.evidence, [calc, quoted(4, "The ledger was wrong")])
  })

  test("a fact the wiki's rules say may never be is refused, and nothing is written", async () => {
    const { book, run, refused } = await library()
    refused("addFact", { text: "마라는 장부를 잃었다.", evidence: [quoted(3, "Mara lost the ledger.")] }, 400, /fact \d+: “Mara lost the ledger\.” is not in ¶3/)
    refused("addFact", { text: "장부가 틀렸다.", evidence: [quoted(4, "the")] }, 400, /is \d+ times in ¶4/)
    refused("addFact", { text: "마라는 장부를 맡았다.", entryIds: [99], evidence: [quoted(3, "Mara kept the ledger.")] }, 400, /about entry 99, which is not in the wiki/)
    refused("addFact", { text: "마라는 장부를 맡았다.", evidence: [{ kind: "source", sourceId: 7, quote: "Mara" }] }, 400, /source 7, which is not kept/)
    refused("addFact", { text: "마라는 장부를 맡았다.", evidence: [] }, 400, /addFact/)
    refused("addFact", { text: "마라는 장부를 맡았다.", date: "1885년", evidence: [quoted(3, "Mara kept the ledger.")] }, 400, /a date/)
    const fact = run("addFact", { text: "마라는 장부를 맡았다.", evidence: [quoted(3, "Mara kept the ledger.")] })!.id
    refused("setFact", { id: fact, evidence: [quoted(3, "Mara lost the ledger.")] }, 400, /is not in ¶3/)
    assert.deepEqual(book.getWiki().facts.map((f) => f.evidence), [[quoted(3, "Mara kept the ledger.")]], "as it was")
  })

  test("a name is a glossary term first, and names one entry; a term that names one stays in the glossary", async () => {
    const { run, refused } = await library()
    refused("addEntry", { kind: "person", name: "누구", terms: ["Nobody"] }, 400, /“Nobody” is not in the glossary/)
    const mara = run("addEntry", { kind: "person", name: "마라", terms: ["Mara"] })!.id
    refused("addEntry", { kind: "person", name: "또 마라", terms: ["Mara"] }, 409, new RegExp(`names entry ${mara} already`))
    refused("removeGlossaryWord", { bookId: 1, term: "Mara" }, 409, new RegExp(`names entry ${mara} of the wiki`))
  })

  test("what a fact is about, or rests on, is not taken out from under it", async () => {
    const { run, refused } = await library()
    const mara = run("addEntry", { kind: "person", name: "마라", terms: ["Mara"] })!.id
    const register = run("addSource", { tier: 1, title: "Harbor Register", publisher: "An archive", url: "https://example.org/register" })!.id
    run("addFact", { text: "마라는 장부를 맡았다.", entryIds: [mara], evidence: [quoted(3, "Mara kept the ledger."), { kind: "source", sourceId: register, quote: "Mara, clerk" }] })
    refused("deleteEntry", { id: mara }, 409, /has a fact about it/)
    refused("deleteSource", { id: register }, 409, /is evidence for a fact/)
    refused("deleteSegment", { id: 3 }, 400, /wiki_evidence/)
  })

  test("each change is taken back and done again exactly, the entry's names with it", async () => {
    const { book, writer, run } = await library()
    const empty = book.getWiki()
    const mara = run("addEntry", { kind: "person", name: "마라", terms: ["Mara"] })!.id
    const fact = run("addFact", { text: "마라는 장부를 맡았다.", entryIds: [mara], evidence: [quoted(3, "Mara kept the ledger.")] })!.id
    const first = book.getWiki()
    run("setFact", { id: fact, text: "마라가 장부를 맡았다.", tags: ["author-view"], evidence: [quoted(3, "Mara kept the ledger."), quoted(4, "The ledger was wrong")] })
    run("setEntry", { id: mara, name: "마라 씨", terms: ["Mara", "ledger"] })
    const changed = book.getWiki()
    writer.undo()
    writer.undo()
    assert.deepEqual(book.getWiki(), first)
    writer.redo()
    writer.redo()
    assert.deepEqual(book.getWiki(), changed)
    run("deleteFact", { id: fact })
    run("deleteEntry", { id: mara })
    writer.undo()
    writer.undo()
    assert.deepEqual(book.getWiki(), changed, "brought back under their own ids")
    for (let i = 0; i < 4; i++) writer.undo()
    assert.deepEqual(book.getWiki(), empty)
  })

  test("a writer that says what it saw is refused when it is not what is there", async () => {
    const { run, refused } = await library()
    const fact = run("addFact", { text: "마라는 장부를 맡았다.", evidence: [quoted(3, "Mara kept the ledger.")] })!.id
    refused("setFact", { id: fact, text: "마라가 장부를 맡았다.", was: "다른 문장" }, 409, /changed since it was read/)
    refused("deleteFact", { id: fact, was: "다른 문장" }, 409, /changed since it was read/)
  })

  test("a fact's evidence goes with its words when a paragraph is cut or joined, and back again", async () => {
    const { book, writer, run } = await library()
    const fact = run("addFact", { text: "장부는 틀렸다. 상자 하나를 두 번 셌다.", evidence: [quoted(4, "wrong in small ways"), quoted(4, "A crate counted twice")] })!.id
    const evidence = () => book.getWiki().facts.find((f) => f.id === fact)!.evidence.map((e) => (e.kind === "book" ? e.segmentId : null))
    // ¶4: “The ledger was wrong in small ways, and she knew it. A crate counted twice, …”
    const source = book.getSegments([4])[0]!.sourceText
    const [head, tail] = writer.execute("splitSegment", { id: 4, offset: source.indexOf("A crate") }) as { id: number }[]
    assert.deepEqual(evidence(), [head!.id, tail!.id], "each with the part that has its words")
    writer.undo()
    assert.deepEqual(evidence(), [4, 4])
    writer.execute("mergeWithNext", { id: 3 })
    assert.deepEqual(evidence(), [3, 3], "joined, both with the paragraph they are in now")
    writer.undo()
    assert.deepEqual(evidence(), [4, 4])
  })

  test("Claude's fact stands in the way of taking back a join of the paragraph it quotes, not of a translation's edit", async () => {
    const { writer, sql } = await library()
    const claude = { actor: "agent" as const, toolUseId: "toolu_fact" }
    const translation = () => sql.prepare("SELECT target_text FROM segment WHERE id = 3").get()?.target_text ?? null
    // the translator edits ¶3's translation, then Claude writes a fact quoting ¶3: the edit is still the translator's to take back
    writer.execute("updateSegment", { id: 3, targetDoc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "마라가 장부를 맡았다." }] }] } })
    writer.execute("addFact", { text: "마라는 장부를 맡았다.", evidence: [quoted(3, "Mara kept the ledger.")] }, claude)
    assert.ok(writer.undo())
    assert.equal(translation(), null)
    // the translator joins ¶4 and ¶5, then Claude writes a fact quoting the joined paragraph: the join cannot be taken back
    // from under it, until the fact goes
    writer.execute("mergeWithNext", { id: 4 })
    writer.execute("addFact", { text: "감찰관이 왔다.", evidence: [quoted(4, "the inspector finally came")] }, claude)
    assert.throws(() => writer.undo(), (e) => e instanceof RequestError && e.status === 409)
    writer.undoAgent(["toolu_fact"])
    assert.ok(writer.undo(), "the join")
  })

  test("every table with rows of a paragraph is moved with it and holds it — or is named here as handled on its own", async () => {
    const { sql } = await library()
    // drafts are dropped with a paragraph merged away; boxes are set anew on a split and a join; the source of another
    // edition goes with its paragraph; an answer to a write Claude asked to make is a record of what was, the paragraph
    // as it was numbered then (docs/records.md §3.2)
    const ON_ITS_OWN = ["draft", "segment_box", "source_before", "agent_decision"]
    const tables = sql.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((r) => String(r.name))
      .filter((t) => sql.prepare(`SELECT 1 FROM pragma_table_info('${t}') WHERE name = 'segment_id'`).get())
    assert.deepEqual(tables.filter((t) => !ON_ITS_OWN.includes(t)).sort(), [...BELONGING].sort(), "moved on a split and a join")
    assert.deepEqual([...HOLDING].sort(), [...BELONGING].sort(), "kept through another edition")
  })

  // the wiki's inbox (docs/wiki-inbox.md)
  const inbox = (sql: DatabaseSync) => sql.prepare("SELECT * FROM wiki_inbox ORDER BY id").all().map((r) => ({ ...r }))
  /** Words of a paragraph's source, as the page names them: where they are, at the version it sees. */
  const wordsOf = (sql: DatabaseSync, id: number, words: string) => {
    const row = sql.prepare("SELECT source_text, version FROM segment WHERE id = ?").get(id)!
    const start = String(row.source_text).indexOf(words)
    assert.ok(start >= 0, words)
    return { start, end: start + words.length, expectVersion: Number(row.version) }
  }

  test("a note for readers is put on words of the source, left out and put back; all of it is taken back and done again exactly", async () => {
    const { writer, sql, run, refused } = await library()
    const at = wordsOf(sql, 3, "the ledger")
    const note = run("addInboxNote", { segmentId: 3, at, body: "장부가 무엇이었나" })!.id
    const { kind, chapter_id, segment_id, src_exact, src_start, version, body, state } = inbox(sql)[0]!
    assert.deepEqual({ kind, chapter_id, segment_id, src_exact, src_start, version, body, state }, { kind: "note", chapter_id: null, segment_id: 3, src_exact: "the ledger", src_start: at.start, version: at.expectVersion, body: "장부가 무엇이었나", state: "open" })
    refused("addInboxNote", { segmentId: 3, at: { ...at, expectVersion: at.expectVersion - 1 }, body: "" }, 409, /changed since/)
    refused("addInboxNote", { segmentId: 3, at: { ...at, end: at.start }, body: "" }, 400, /placed at some words/)
    // left out as the same as what the wiki has, and put back; what is no way between them is refused
    run("dropInbox", { id: note, resolution: "duplicate" })
    refused("dropInbox", { id: note, resolution: "dropped" }, 400, /left out already/)
    run("reopenInbox", { id: note })
    refused("reopenInbox", { id: note }, 400, /waiting/)
    // its line may be blank
    run("addInboxNote", { segmentId: 4, at: wordsOf(sql, 4, "small ways"), body: "" })

    const kept = inbox(sql)
    while (writer.undo() !== null);
    assert.deepEqual(inbox(sql), [])
    while (writer.redo() !== null);
    assert.deepEqual(inbox(sql), kept)
  })

  test("what Claude finds is kept once, wherever it is found from, left out or not; a note it was found from is not taken back from under it", async () => {
    const { writer, sql, run, refused } = await library()
    const claude = { actor: "agent" as const, toolUseId: "toolu_found" }
    const find = (params: Record<string, unknown>) => writer.execute("addInboxFinding", params, claude) as { id: number }
    const note = run("addInboxNote", { segmentId: 3, at: wordsOf(sql, 3, "Mara"), body: "" })!.id
    const fact = { text: "마라는 장부를 맡았다.", tags: [], entryIds: [], evidence: [quoted(3, "Mara kept the ledger.")] }
    const found = find({ kind: "fact", segmentId: 3, chapterId: null, parentId: note, payload: fact })
    // the same fact, its blanks aside, found of the chapter; then left out, and found again
    assert.deepEqual(find({ kind: "fact", segmentId: null, chapterId: 1, parentId: null, payload: { ...fact, text: " 마라는  장부를 맡았다." } }), found)
    run("dropInbox", { id: found.id, resolution: "dropped" })
    assert.deepEqual(find({ kind: "fact", segmentId: 3, chapterId: null, parentId: note, payload: fact }), found)
    find({ kind: "source", segmentId: null, chapterId: 1, parentId: null, payload: { factId: 1, sourceId: 1, quote: "kept the ledger", reading: "장부를 맡았다" } })
    assert.deepEqual(inbox(sql).map((r) => [r.kind, r.state, r.parent_id]), [["note", "open", null], ["fact", "canceled", note], ["source", "open", null]])
    refused("addInboxFinding", { kind: "fact", segmentId: 3, chapterId: 1, parentId: null, payload: fact }, 400, /one of them/)
    refused("addInboxFinding", { kind: "fact", segmentId: null, chapterId: null, parentId: null, payload: fact }, 400, /one of them/)
    refused("addInboxFinding", { kind: "fact", segmentId: null, chapterId: 9, parentId: null, payload: fact }, 404, /chapter 9/)
    refused("addInboxFinding", { kind: "fact", segmentId: 3, chapterId: null, parentId: 99, payload: fact }, 404, /99/)
    refused("addInboxFinding", { kind: "fact", segmentId: 3, chapterId: null, parentId: null, payload: { ...fact, evidence: [] } }, 400, /evidence/)

    // the translator's drop is taken back; the note, not while what Claude found from it stands
    assert.ok(writer.undo())
    assert.throws(() => writer.undo(), (e) => e instanceof RequestError && e.status === 409)
    writer.undoAgent(["toolu_found"])
    assert.ok(writer.undo(), "the note")
    assert.deepEqual(inbox(sql), [])
  })

  test("the words chosen for readers go with their paragraph when it is split or joined, and come back with it", async () => {
    const { writer, sql, run } = await library()
    run("addInboxNote", { segmentId: 4, at: wordsOf(sql, 4, "small ways"), body: "" })
    const where = () => {
      const r = inbox(sql)[0]!
      const text = String(sql.prepare("SELECT source_text FROM segment WHERE id = ?").get(Number(r.segment_id))!.source_text)
      return [r.segment_id, text.slice(Number(r.src_start), Number(r.src_end))]
    }
    const [, tail] = writer.execute("splitSegment", { id: 4, offset: "The ledger was wrong in".length }) as { id: number }[]
    assert.deepEqual(where(), [tail!.id, "small ways"])
    writer.undo()
    assert.deepEqual(where(), [4, "small ways"])
    writer.execute("mergeWithNext", { id: 3 })
    assert.deepEqual(where(), [3, "small ways"])
    writer.undo()
    assert.deepEqual(where(), [4, "small ways"])
  })

  test("a note is taken into the wiki as one change — a new entry and fact, a new fact about an entry there, or into a fact there — or, refused, not at all; ⌘Z takes it back whole", async () => {
    const { writer, book, sql, run, refused } = await library()
    const note = (id: number, words: string) => run("addInboxNote", { segmentId: id, at: wordsOf(sql, id, words), body: "" })!.id
    const take = (id: number, into: unknown) => writer.execute("takeInbox", { id, into }) as { id: number; factId: number }
    const [kept, wrong, handed, knew, twice] = [note(3, "Mara kept the ledger."), note(4, "The ledger was wrong"), note(5, "the ledger"), note(4, "she knew it"), note(3, "what")]
    const state = () => ({ wiki: book.getWiki(), inbox: inbox(sql) })
    const before = state()

    // refused, nothing is taken: a note's fact is the translator's sentence; words more than once in their paragraph are no evidence
    refused("takeInbox", { id: kept, into: { to: "new", entry: { kind: "person", name: "마라", terms: ["Mara"] } } }, 400, /sentence/)
    refused("takeInbox", { id: twice, into: { to: "new", entry: { kind: "other", name: "무엇" }, fact: { text: "무엇인가가 있었다." } } }, 400, /2 times in ¶3/)
    assert.deepEqual(state(), before)

    const mara = take(kept, { to: "new", entry: { kind: "person", name: "마라", terms: ["Mara"] }, fact: { text: "마라는 장부를 맡았다." } })
    const ledger = take(wrong, { to: "new", entry: { kind: "other", name: "장부", terms: ["ledger"] }, fact: { text: "장부에는 작은 틀림이 있었다." } })
    const entry = (name: string) => book.getWiki().entries.find((e) => e.name === name)!.id
    // the words name the ledger: where they may go is its entry, and its fact
    assert.deepEqual(book.matchInbox(handed), { entryIds: [entry("장부")], factIds: [ledger.factId] })
    take(handed, { to: "fact", factId: ledger.factId })
    const knewIt = take(knew, { to: "entry", entryId: entry("마라"), fact: { text: "마라는 장부가 틀린 줄 알았다." } })
    assert.deepEqual(book.getWiki().facts.map((f) => [f.text, f.chapter, f.entryIds, f.evidence]), [
      ["마라는 장부를 맡았다.", 1, [entry("마라")], [quoted(3, "Mara kept the ledger.")]],
      ["장부에는 작은 틀림이 있었다.", 1, [entry("장부")], [quoted(4, "The ledger was wrong"), quoted(5, "the ledger")]],
      ["마라는 장부가 틀린 줄 알았다.", 1, [entry("마라")], [quoted(4, "she knew it")]],
    ])
    assert.deepEqual(inbox(sql).map((r) => [r.id, r.state, r.resolution, r.fact_id]), [
      [kept, "done", "taken", mara.factId], [wrong, "done", "taken", ledger.factId], [handed, "done", "merged", ledger.factId], [knew, "done", "taken", knewIt.factId], [twice, "open", null, null],
    ])
    refused("takeInbox", { id: handed, into: { to: "fact", factId: ledger.factId } }, 400, /taken into the wiki already/)
    refused("reopenInbox", { id: handed }, 400, /taken into the wiki/)

    const after = state()
    for (let i = 0; i < 4; i++) writer.undo()
    assert.deepEqual(state(), before)
    for (let i = 0; i < 4; i++) writer.redo()
    assert.deepEqual(state(), after)
  })

  test("what Claude found is taken as it was found, a source into its own fact; a fact taken out leaves what was taken into it taken, tied again when it comes back", async () => {
    const { writer, book, sql, run, refused } = await library()
    const claude = { actor: "agent" as const, toolUseId: "toolu_taken" }
    const find = (params: Record<string, unknown>) => writer.execute("addInboxFinding", params, claude) as { id: number }
    const take = (id: number, into: unknown) => writer.execute("takeInbox", { id, into }) as { id: number; factId: number }
    const mara = run("addEntry", { kind: "person", name: "마라", terms: ["Mara"] })!.id
    const fact = find({ kind: "fact", segmentId: 3, chapterId: null, parentId: null, payload: { text: "마라는 장부를 맡았다.", tags: [], entryIds: [mara], evidence: [quoted(3, "Mara kept the ledger.")] } })
    const { factId } = take(fact.id, { to: "entry", entryId: mara })
    const sourceId = run("addSource", { tier: 2, title: "Harbor records", publisher: "Port office", url: "https://example.org/harbor" })!.id
    const source = find({ kind: "source", segmentId: null, chapterId: 1, parentId: null, payload: { factId, sourceId, quote: "kept the books", reading: "장부를 맡았다", tag: "differs" } })
    assert.deepEqual(book.matchInbox(source.id), { entryIds: [mara], factIds: [factId] })
    refused("takeInbox", { id: source.id, into: { to: "entry", entryId: mara } }, 400, /its own fact/)
    take(source.id, { to: "fact", factId })
    assert.deepEqual(book.getWiki().facts.map((f) => [f.text, f.tags, f.entryIds, f.evidence]), [
      ["마라는 장부를 맡았다.", ["differs"], [mara], [quoted(3, "Mara kept the ledger."), { kind: "source", sourceId, quote: "kept the books" }]],
    ])

    const tied = () => inbox(sql).map((r) => [r.state, r.fact_id])
    run("deleteFact", { id: factId })
    assert.deepEqual(tied(), [["done", null], ["done", null]])
    writer.undo()
    assert.deepEqual(tied(), [["done", factId], ["done", factId]])
  })

  test("the wiki is read with its inbox, open and closed, chapter by chapter in the order of the book", async () => {
    const { path, writer, book, sql, run } = await library()
    // a second chapter, of one paragraph
    const db = new DatabaseSync(path)
    const text = "The scales were older than the harbor."
    db.exec("INSERT INTO chapter(id, book_id, idx, title, start_page) VALUES (2, 1, 1, '2: The Scales', 2)")
    db.prepare("INSERT INTO segment(id, chapter_id, idx, kind, page_start, page_end, source_doc, source_text, status) VALUES (6, 2, 0, 'paragraph', 2, 2, ?, ?, 'untranslated')")
      .run(JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] }), text)
    db.close()
    const note = (id: number, words: string, body = "") => run("addInboxNote", { segmentId: id, at: wordsOf(sql, id, words), body })!.id
    const later = note(4, "small ways")
    const first = note(3, "the ledger", "장부")
    const earlier = note(4, "The ledger")
    const scales = note(6, "scales")
    const found = writer.execute("addInboxFinding", { kind: "fact", segmentId: null, chapterId: 2, parentId: null, payload: { text: "저울은 항구보다 오래됐다.", tags: [], entryIds: [], evidence: [quoted(6, text)] } }, { actor: "agent", toolUseId: "toolu_read" }) as { id: number }
    run("dropInbox", { id: later, resolution: "dropped" })
    const { factId } = writer.execute("takeInbox", { id: first, into: { to: "new", entry: { kind: "other", name: "장부" }, fact: { text: "장부는 마라가 썼다." } } }) as { factId: number }

    // in a chapter, what is of the chapter as a whole first, then by paragraph and by where the words are
    const inbox = book.getWiki().inbox
    assert.deepEqual(inbox.map((i) => [i.id, i.kind, i.chapterId, i.segmentId, i.state, i.resolution, i.factId]), [
      [first, "note", 1, 3, "done", "taken", factId],
      [earlier, "note", 1, 4, "open", null, null],
      [later, "note", 1, 4, "canceled", "dropped", null],
      [found.id, "fact", 2, null, "open", null, null],
      [scales, "note", 2, 6, "open", null, null],
    ])
    // a note with its words where they are, and its line; what Claude found, as it was found
    const [taken, , , fact] = inbox
    assert.ok(taken?.kind === "note" && taken.anchor.exact === "the ledger" && taken.body === "장부")
    assert.ok(fact?.kind === "fact" && fact.fact.text === "저울은 항구보다 오래됐다.")
  })

  test("a fact Claude found on a page of the web is taken with the page made a source of the wiki — the one at its address, if the wiki has one — and taken back with it", async () => {
    const { writer, book } = await library()
    const page = { url: "https://example.org/harbor", title: "Harbor records", publisher: "Port office", tier: 2 }
    const find = (text: string, quote: string) =>
      writer.execute("addInboxFinding", { kind: "fact", segmentId: 3, chapterId: null, parentId: null, payload: { text, tags: [], entryIds: [], evidence: [{ kind: "web", page, quote }] } }, { actor: "agent", toolUseId: `toolu_${quote}` }) as { id: number }
    const take = (id: number, name: string) => writer.execute("takeInbox", { id, into: { to: "new", entry: { kind: "other", name } } })
    take(find("항구에는 장부가 있었다.", "the harbor kept a ledger").id, "항구")
    take(find("장부는 마라가 썼다.", "Mara wrote it").id, "장부")
    const wiki = book.getWiki()
    assert.deepEqual(wiki.sources.map((s) => [s.url, s.title, s.publisher, s.tier]), [[page.url, page.title, page.publisher, 2]])
    const sourceId = wiki.sources[0]!.id
    assert.deepEqual(wiki.facts.map((f) => f.evidence), [[{ kind: "source", sourceId, quote: "the harbor kept a ledger" }], [{ kind: "source", sourceId, quote: "Mara wrote it" }]])
    writer.undo()
    writer.undo()
    assert.deepEqual([book.getWiki().sources, book.getWiki().facts], [[], []])
  })
})
