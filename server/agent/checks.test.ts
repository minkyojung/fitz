// The checks on what Claude wrote: what is wrong now and was not before the turn. On the invented book.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { RequestError, openBook } from "../book.ts"
import { openWriter } from "../commands.ts"
import { checkTranslations, reasonFor } from "./checks.ts"
import { fixtureBook } from "./fixture-book.ts"

describe("the checks on Claude's translations", () => {
  let dir: string
  let n = 0
  const open: { close: () => void }[] = []
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-checks-")) })
  after(() => {
    for (const o of open) o.close()
    rmSync(dir, { recursive: true, force: true })
  })

  /** The fixture book (its glossary has the inspector) with more of a glossary, and notes. ¶3 has Mara and the ledger, ¶4 the ledger, ¶5 the inspector and the
   *  ledger. */
  const library = async () => {
    const path = await fixtureBook(join(dir, `book-${n++}.db`))
    const db = new DatabaseSync(path)
    const term = db.prepare("INSERT INTO glossary(book_id, term, translation, aliases) VALUES (1, ?, ?, ?)")
    term.run("ledger", "장부", "원장, 치부책")
    term.run("Mara", "마라", null)
    term.run("crate", "", null) // no form agreed yet
    const note = db.prepare("INSERT INTO note(id, segment_id, kind, src_exact, tgt_exact, tgt_prefix, tgt_suffix, tgt_start, tgt_end) VALUES (?, ?, ?, ?, ?, '', '', 0, 0)")
    note.run(11, 2, "translator", null, "늘어선 등불")
    note.run(12, 2, "author", "quay", "부두")
    note.run(13, 2, "author", "lamps", null) // never placed in the translation
    note.run(14, 5, "author", "books", "장부") // placed, in a paragraph that has no translation now
    db.close()
    const book = openBook(path)
    const writer = openWriter(path)
    open.push(book, writer)
    const write = (id: number, text: string | null) =>
      writer.execute("updateSegment", { id, targetDoc: text === null ? null : { type: "doc", content: text.split("\n").map((t) => ({ type: "paragraph", content: t ? [{ type: "text", text: t }] : [] })) } })
    const check = (...was: [number, string][]) => checkTranslations(book, new Map(was))
    return { book, write, check }
  }
  const TWO = "항구는 마을보다 먼저 깨어났다. 다섯 시면 부두를 따라 늘어선 등불은 이미 꺼져 있었다."
  const ledger = (segmentId: number) => ({ segmentId, kind: "term", term: "ledger", forms: ["장부", "원장", "치부책"] })

  test("a term of the source without any of its agreed forms is wrong; the agreed form, or an alias, is right", async () => {
    const { write, check } = await library()
    write(4, "공책은 사소하게 틀렸다.")
    assert.deepEqual(check([4, ""]), [ledger(4)])
    write(4, "장부는 사소하게 틀렸다.")
    assert.deepEqual(check([4, ""]), [])
    write(4, "치부책은 사소하게 틀렸다.")
    assert.deepEqual(check([4, ""]), [], "an alias will do; a term with no form agreed is not judged")
    write(3, "그 여자가 공책을 맡았다.")
    assert.deepEqual(check([3, ""]).map((f) => f.kind === "term" && f.term), ["ledger", "Mara"], "each term")
  })

  test("a term missing before the turn is not Claude's; one that was there and is gone is", async () => {
    const { write, check } = await library()
    write(4, "공책은 조금 틀렸다.")
    assert.deepEqual(check([4, "공책은 사소하게 틀렸다."]), [], "it was missing before, and still is")
    assert.deepEqual(check([4, "장부는 사소하게 틀렸다."]), [ledger(4)], "it was there, and is gone")
    assert.deepEqual(check([4, "원장은 사소하게 틀렸다."]), [ledger(4)], "there as an alias counts as there")
    // one missing before does not hide another that went
    write(3, "그 여자가 공책을 맡았다.")
    assert.deepEqual(check([3, "그 여자가 장부를 맡았다."]), [ledger(3)])
  })

  test("a note whose words were in the translation and are gone is wrong; one never placed, or already lost, is not Claude's", async () => {
    const { write, check } = await library()
    write(2, TWO)
    assert.deepEqual(check([2, TWO]), [])
    write(2, TWO.replace("등불", "가로등"))
    assert.deepEqual(check([2, TWO]), [{ segmentId: 2, kind: "note", noteId: 11, noteKind: "translator", quote: "늘어선 등불" }])
    write(2, "항구가 먼저 깼다.")
    assert.deepEqual(check([2, TWO]).map((f) => f.kind === "note" && f.noteId), [11, 12], "each note")
    assert.deepEqual(check([2, "항구는 일찍 깼다."]), [], "both were lost before the turn")
    // moved within the translation, the words are still there
    write(2, "늘어선 등불은 부두에서 이미 꺼져 있었다. 항구는 먼저 깨어났다.")
    assert.deepEqual(check([2, TWO]), [])
    // a first translation cannot lose what no translation held
    write(5, "감찰관이 마침내 와서 책을 보자고 했다.")
    assert.deepEqual(check([5, ""]).filter((f) => f.kind === "note"), [])
  })

  test("each paragraph asked about, in the order asked, and no other; one with no translation now has nothing to check", async () => {
    const { write, check } = await library()
    write(3, "그 여자가 장부를 맡았다.")
    write(4, "공책은 틀렸다.")
    write(5, "검사관이 왔다.")
    assert.deepEqual(check([5, ""], [3, ""]).map((f) => [f.segmentId, f.kind === "term" && f.term]), [[5, "inspector"], [5, "ledger"], [3, "Mara"]])
    write(4, null)
    assert.deepEqual(check([4, "장부는 틀렸다."]), [])
    write(2, null)
    assert.deepEqual(check([2, TWO]), [], "nor one with notes")
    assert.deepEqual(check(), [])
  })

  test("a paragraph that is not there cannot be checked: that is an error, never a pass", async () => {
    const { check } = await library()
    assert.throws(() => check([999, ""]), (e) => e instanceof RequestError && e.status === 404)
  })

  test("what Claude is told: where, what, what makes it right — and leave to say it is right as it is", () => {
    assert.equal(
      reasonFor([
        { segmentId: 3, kind: "term", term: "Mara", forms: ["마라"] },
        { segmentId: 4, kind: "term", term: "ledger", forms: ["장부", "원장", "치부책"] },
        { segmentId: 2, kind: "note", noteId: 11, noteKind: "translator", quote: "늘어선 등불" },
        { segmentId: 2, kind: "note", noteId: 12, noteKind: "author", quote: "부두" },
      ]),
      [
        "fitz checked the translations you wrote this turn and found:",
        "- ¶3: the source has “Mara”; the glossary's agreed form is “마라”, and the translation does not have it.",
        "- ¶4: the source has “ledger”; the glossary's agreed form is “장부” (also accepted: 원장, 치부책), and the translation has none of them.",
        "- ¶2: a translator's note is placed at “늘어선 등불” in the translation, and those words are gone. Keep them, so the note keeps its place.",
        "- ¶2: an author's note is placed at “부두” in the translation, and those words are gone. Keep them, so the note keeps its place.",
        "Fix these with edit_translation, or with set_translation where more must change (read the paragraph again for its version), then stop. If one is right as it is (a term used in another sense, or wording the translator asked you for), leave it, say why in one line and stop.",
      ].join("\n"),
    )
  })
})
