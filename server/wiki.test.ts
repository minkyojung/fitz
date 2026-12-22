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
      facts: [{ id: fact, text: "마라는 장부를 맡았다.", tags: [], entryIds: [mara], evidence: [quoted(3, "Mara kept the ledger.")] }],
      sources: [],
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
})
