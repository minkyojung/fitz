// What the book lets Claude do (docs/proposals.md §3): all on while the book sets none, set by a command and taken back
// exactly; and what readers will read never let unasked — refused, and read as not set if a book holds it.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { NO_RULES } from "../shared/protocol.ts"
import { openBook, RequestError } from "./book.ts"
import { openWriter } from "./commands.ts"
import { newBook } from "./testing.ts"

describe("the book's AI rules", () => {
  let dir: string
  let n = 0
  const open: { close: () => void }[] = []
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-policy-")) })
  after(() => {
    for (const o of open) o.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const fixture = async () => {
    const path = await newBook(join(dir, `book-${n++}.db`))
    const writer = openWriter(path)
    const book = openBook(path)
    const sql = new DatabaseSync(path)
    open.push(writer, book, sql)
    const kept = () => sql.prepare("SELECT value FROM meta WHERE key = 'ai_rules'").get()?.value ?? null
    const ops = () => sql.prepare("SELECT name, actor, segment_ids FROM ops ORDER BY id").all().map((r) => ({ ...r }))
    return { writer, book, sql, kept, ops }
  }

  test("are all on while the book sets none; set by a command, only what is given, logged and taken back exactly", async () => {
    const { writer, book, kept, ops } = await fixture()
    assert.deepEqual(book.aiRules(), { web: "on", draft: "on", phrase: "on", note: "on", wiki: "on", glossary: "on" })
    assert.deepEqual(writer.execute("setAiRules", { draft: "off", glossary: "auto" }), { ...NO_RULES, draft: "off", glossary: "auto" })
    assert.deepEqual(writer.execute("setAiRules", { web: "off" }), { ...NO_RULES, web: "off", draft: "off", glossary: "auto" })
    // the same again is no change: nothing is logged
    writer.execute("setAiRules", { draft: "off" })
    assert.deepEqual(ops(), [1, 2].map(() => ({ name: "setAiRules", actor: "translator", segment_ids: "[]" })))
    // only what is set to other than where it is while none is set is kept
    writer.execute("setAiRules", { glossary: "on" })
    assert.equal(kept(), JSON.stringify({ web: "off", draft: "off" }))

    while (writer.undo() !== null);
    assert.deepEqual(book.aiRules(), NO_RULES)
    assert.equal(kept(), null, "the book is as it was before")
    while (writer.redo() !== null);
    assert.deepEqual(book.aiRules(), { ...NO_RULES, web: "off", draft: "off" })
  })

  test("never let what readers will read be written unasked: refused, and read as not set if a book holds it; one rule read so takes no other with it", async () => {
    const { writer, book, sql, ops } = await fixture()
    for (const params of [{ draft: "auto" }, { phrase: "auto" }, { note: "auto" }, { wiki: "auto" }, { web: "auto" }, { draft: "ask" }, { check: "off" }, {}])
      assert.throws(() => writer.execute("setAiRules", params), (e) => e instanceof RequestError && e.status === 400, JSON.stringify(params))
    assert.deepEqual(ops(), [])

    const put = (value: string) => sql.prepare("INSERT OR REPLACE INTO meta(key, value) VALUES ('ai_rules', ?)").run(value)
    put(JSON.stringify({ phrase: "auto", note: "maybe", glossary: "auto", web: "off" }))
    assert.deepEqual(book.aiRules(), { ...NO_RULES, glossary: "auto", web: "off" })
    put("not JSON")
    assert.deepEqual(book.aiRules(), NO_RULES)
  })
})
