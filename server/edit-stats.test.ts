// The counts of what a book records of the work on it (scripts/edit-stats.ts): the changes the translator and Claude
// made, whose words each translation began as, notes, memos, the glossary, suggestions — and never a word of the book.
import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { editStats } from "../scripts/edit-stats.ts"
import { openWriter, type By } from "./commands.ts"
import { LATEST } from "./migrate.ts"
import { newBook } from "./testing.ts"

const ROOT = resolve(import.meta.dirname, "..")
const SCRIPT = join(ROOT, "scripts/edit-stats.ts")
const docOf = (...blocks: string[]) => ({ type: "doc", content: blocks.map((text) => ({ type: "paragraph", content: text ? [{ type: "text", text }] : [] })) })
const claude = (n: number | string): By => ({ actor: "agent", toolUseId: `toolu_${n}` })

const SOURCES = [
  "The harbour woke before the town.",
  "Lamps were still lit along the quay.",
  "A ship came in with no flag.",
  "Nobody on the pier spoke.",
  "The customs man counted twice.",
  "Gulls followed the cart uphill.",
  "The baker opened late that day.",
  "The bell rang at noon.",
  "Then the bell went quiet.",
]
/** Translations the book had before any change was logged, by paragraph id. */
const IMPORTED: Record<number, string> = { 4: "부두에서는 아무도 말하지 않았다.", 6: "갈매기들이 수레를 따라 언덕을 올랐다.", 8: "정오에 종이 울렸다.", 9: "종소리가 그쳤다." }
/** What the prototype's log says Claude wrote into ¶9: not what is there now, so the log does not join up. */
const LOGGED_ELSEWHERE = "종소리가 멎었다."
const WRITTEN = {
  claude1: "항구가 마을보다 먼저 깨어났다.",
  translator1: "항구는 마을보다 먼저 깨어났다.",
  claude2: "부두를 따라 등불이 아직 켜져 있었다.",
  translator3: "깃발 없는 배 한 척이 들어왔다.",
  claude3: "깃발을 달지 않은 배 한 척이 들어왔다.",
  translator4: "부두에서는 누구도 말하지 않았다.",
  claude5: "세관원은 두 번 셌다.",
}
const OTHER_WORDS = ["A Book", "Harbour Days", "See the port records.", "항구인지 포구인지", "포구 쪽이 맞다", "포구가 나을까", "국적 없는 배라는 뜻", "Quay", "Customs", "세관", "Pier", "잔교", "아무도", "누구도", "reads more naturally"]
/** Every word of the book the fixture has: none of them may be printed. */
const BOOK_WORDS = [...SOURCES, ...Object.values(IMPORTED), LOGGED_ELSEWHERE, ...Object.values(WRITTEN), ...OTHER_WORDS]

describe("counting what a book records of the work on it", () => {
  let dir: string
  /** The worked book (below), made once: the tests only read it. */
  let path: string

  /** Nine paragraphs, four translated before any change was logged; two of the prototype's changes below the undo floor
   *  (Claude's translation of ¶8, and of ¶9 that is not what ¶9 has), and a comment on ¶8. Then the translator and Claude
   *  at work, through the command layer. */
  const workedBook = async () => {
    const path = await newBook(join(dir, "book.db"), (db) => {
      db.exec("INSERT INTO chapter(id, book_id, idx, title) VALUES (1, 1, 0, 'Harbour Days')")
      const segment = db.prepare("INSERT INTO segment(id, chapter_id, idx, page_start, page_end, source_doc, source_text, target_doc, target_text, status) VALUES (?, 1, ?, 1, 1, ?, ?, ?, ?, ?)")
      SOURCES.forEach((text, i) => {
        const target = IMPORTED[i + 1]
        segment.run(i + 1, i, JSON.stringify(docOf(text)), text, target ? JSON.stringify(docOf(target)) : null, target ?? null, target ? "draft" : "untranslated")
      })
      const op = db.prepare("INSERT INTO ops(name, params, inverse_name, inverse_params, segment_ids, actor, tool_use_id) VALUES (?, ?, ?, ?, ?, ?, ?)")
      const prototypeTranslation = (id: number, text: string, toolUseId: string) =>
        op.run("updateSegment", JSON.stringify({ id, targetDoc: docOf(text), status: "draft" }), "updateSegment", JSON.stringify({ id, targetDoc: null, status: "untranslated" }), `[${id}]`, "agent", toolUseId)
      prototypeTranslation(8, IMPORTED[8]!, "toolu_p1")
      op.run("addComment", JSON.stringify({ id: 3, segmentId: 8 }), "deleteComment", JSON.stringify({ id: 3 }), "[8]", "translator", null)
      prototypeTranslation(9, LOGGED_ELSEWHERE, "toolu_p2")
      db.exec(`INSERT INTO note(id, segment_id, kind, orig_quote, body_source, anchored) VALUES (1, 4, 'author', 'pier', 'See the port records.', 1);
        INSERT INTO comment(id, segment_id, side, src_exact, src_prefix, src_suffix, src_start, src_end, body) VALUES (1, 1, 'source', 'harbour', 'The ', ' woke', 4, 11, '항구인지 포구인지');
        INSERT INTO comment(id, segment_id, side, parent_id, body) VALUES (2, 1, 'source', 1, '포구 쪽이 맞다');
        INSERT INTO glossary(book_id, term, translation) VALUES (1, 'Quay', '');
        INSERT INTO agent_suggestion(conversation_id, task, segment_id, side, quote, replacement, why, base_version, status) VALUES
          ('c1', 'review', 4, 'target', '아무도', '누구도', 'reads more naturally', 1, 'open'),
          ('c1', 'review', 4, 'target', '아무도', '누구도', 'reads more naturally', 1, 'dismissed');`)
    })
    const writer = openWriter(path)
    try {
      const translate = (id: number, text: string, by?: By) =>
        writer.execute("updateSegment", { id, targetDoc: docOf(text), ...(by?.actor === "agent" && { status: "draft" }) }, by) as { version: number }
      const at = (text: string, words: string, version: number) => ({ start: text.indexOf(words), end: text.indexOf(words) + words.length, expectVersion: version })

      // ¶1: Claude's first translation, then the translator's words
      translate(1, WRITTEN.claude1, claude(1))
      const one = translate(1, WRITTEN.translator1)
      // ¶2: Claude's, confirmed by the translator as it is
      translate(2, WRITTEN.claude2, claude(2))
      writer.execute("updateSegment", { id: 2, status: "final" })
      // ¶3: the translator's, then Claude's words in it
      translate(3, WRITTEN.translator3)
      const three = translate(3, WRITTEN.claude3, claude(3))
      // ¶4: translated before the log, changed by the translator
      translate(4, WRITTEN.translator4)
      // ¶6 and ¶7 made one
      writer.execute("mergeWithNext", { id: 6 })
      writer.execute("addNote", { segmentId: 3, at: at(WRITTEN.claude3, "배", three.version), body: "국적 없는 배라는 뜻" }, claude(5))
      const memo = writer.execute("addMemo", { segmentId: 1, side: "target", at: at(WRITTEN.translator1, "항구", one.version), body: "포구가 나을까", kind: "meaning", external: true }) as { id: number }
      writer.execute("setMemo", { id: memo.id, done: true })
      writer.execute("setGlossaryTerm", { bookId: 1, term: "Customs", translation: "세관", kind: "org" })
      // ¶5: Claude's, taken back
      translate(5, WRITTEN.claude5, claude(4))
      assert.equal(writer.undoAgent(["toolu_4"]).length, 1)
      // a term set and taken back
      writer.execute("setGlossaryTerm", { bookId: 1, term: "Pier", translation: "잔교" })
      assert.ok(writer.undo())
    } finally {
      writer.close()
    }
    return path
  }
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "fitz-edit-stats-"))
    path = await workedBook()
  })
  after(() => rmSync(dir, { recursive: true, force: true }))

  test("each record is counted: changes by whom and whether taken back, whose words a translation began as, and the rest", () => {
    const none = { standing: 0, undone: 0 }
    assert.deepEqual(editStats(path), {
      bookVersion: LATEST,
      // ¶7 went into ¶6; ¶5's translation was taken back
      paragraphs: { total: 8, translated: 7, byStatus: { untranslated: 1, draft: 6, reviewed: 0, final: 1 } },
      ops: {
        total: 17,
        byActor: { translator: { standing: 9, undone: 1 }, agent: { standing: 6, undone: 1 } },
        byName: {
          addComment: { translator: { standing: 1, undone: 0 }, agent: none },
          addMemo: { translator: { standing: 1, undone: 0 }, agent: none },
          addNote: { translator: none, agent: { standing: 1, undone: 0 } },
          mergeWithNext: { translator: { standing: 1, undone: 0 }, agent: none },
          setGlossaryTerm: { translator: { standing: 1, undone: 1 }, agent: none },
          setMemo: { translator: { standing: 1, undone: 0 }, agent: none },
          updateSegment: { translator: { standing: 4, undone: 0 }, agent: { standing: 5, undone: 1 } },
        },
        agentWithToolUseId: 7,
        undoFloor: 3,
        atOrBelowUndoFloor: 3,
      },
      translationOrigin: {
        paragraphs: 7,
        // ¶1, ¶2, and ¶8 from the prototype's log; of them ¶1 changed by the translator — ¶2 only confirmed
        firstByAgent: 3,
        firstByAgentChangedByTranslator: 1,
        firstByTranslator: 1,
        // ¶4
        beforeLog: 1,
        // ¶6, merged; ¶9, whose log does not join up with what it has
        notDerivable: 2,
      },
      // replaced translations: ¶1, ¶3 and ¶4 by a change, ¶5 by taking Claude's back
      segmentVersions: { rows: 4, paragraphs: 4 },
      notes: { author: { total: 1, placed: 0, unplaced: 1, translated: 0 }, translator: { total: 1, placed: 1, unplaced: 0, translated: 1 } },
      memos: { total: 2, replies: 1, byKind: { meaning: 1, fact: 0, wording: 0, none: 1 }, done: 1, todo: 1, external: 1, internal: 1 },
      glossary: { total: 2, decided: 1, undecided: 1 },
      suggestions: { total: 2, byStatus: { open: 1, accepted: 0, dismissed: 1, commented: 0 } },
    })
  })

  test("the command line prints the same counts, writes nothing, and prints no word of the book", () => {
    const hash = () => createHash("sha256").update(readFileSync(path)).digest("hex")
    const was = hash()
    const printed = execFileSync(process.execPath, [SCRIPT, path], { encoding: "utf8" })
    assert.equal(hash(), was)
    assert.deepEqual(JSON.parse(printed), editStats(path))
    for (const words of BOOK_WORDS) assert.ok(!printed.includes(words), `printed: ${words}`)
    assert.doesNotMatch(printed, /[ㄱ-ㆎ가-힣]/, "no Korean at all")
  })

  test("a book from before a table or column was added counts it as null; what it has is counted", () => {
    const old = join(dir, "old.db")
    const db = new DatabaseSync(old)
    db.exec(readFileSync(join(ROOT, "db/schema.sql"), "utf8"))
    db.exec("INSERT INTO book(id, title, source_pdf) VALUES (1, 'A Book', '/nowhere.pdf'); INSERT INTO chapter(id, book_id, idx, title) VALUES (1, 1, 0, 'Harbour Days'); DROP TABLE agent_suggestion")
    db.prepare("INSERT INTO segment(id, chapter_id, idx, page_start, page_end, source_doc, source_text, target_doc, target_text, status) VALUES (1, 1, 0, 1, 1, ?, ?, ?, ?, 'draft')")
      .run(JSON.stringify(docOf(SOURCES[0]!)), SOURCES[0]!, JSON.stringify(docOf(WRITTEN.translator1)), WRITTEN.translator1)
    db.close()
    const stats = editStats(old)
    assert.equal(stats.bookVersion, 0)
    assert.equal(stats.suggestions, null)
    // the memos' kind and audience came with book version 5
    assert.deepEqual(stats.memos, { total: 0, replies: 0, byKind: null, done: 0, todo: 0, external: null, internal: null })
    assert.deepEqual([stats.ops?.total, stats.ops?.undoFloor, stats.ops?.atOrBelowUndoFloor], [0, null, null])
    assert.deepEqual(stats.translationOrigin, { paragraphs: 1, firstByAgent: 0, firstByAgentChangedByTranslator: 0, firstByTranslator: 0, beforeLog: 1, notDerivable: 0 })
  })

  test("a book that is not there is refused", () => {
    assert.throws(() => editStats(join(dir, "nowhere.db")), /no book database at/)
  })
})
