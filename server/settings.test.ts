// The app's settings file: kept whole, read forgivingly, and never in the way of opening the book.
import assert from "node:assert/strict"
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { after, before, describe, test } from "node:test"

import type { Settings } from "../shared/protocol.ts"
import { openSettings } from "./settings.ts"

const NOTHING: Settings = { claudeWidth: null, claudeOpen: null, sidebarOpen: null, scanSize: null, view: null, conversationId: null, claudeDraft: null, noteDrafts: null, newNoteDrafts: null, termDraft: null, lastChoice: null, newConversationChoice: null, principlesDraft: null }
const SOME: Settings = {
  claudeWidth: 480,
  claudeOpen: true,
  sidebarOpen: false,
  scanSize: 37.5,
  view: { stage: "review", chapterId: 3, middle: "chapter", segmentId: 42 },
  conversationId: "c0ffee00-0000-4000-8000-000000000000",
  claudeDraft: { convId: "c0ffee00-0000-4000-8000-000000000000", text: "이 단락의 어조는" },
  // an author's note's translation cleared and not yet saved is something written too
  noteDrafts: { "12": { text: "역주를 고치는 중", was: "역주" }, "40": { text: "", was: "Translation" } },
  newNoteDrafts: { "7": { at: { start: 3, end: 9, expectVersion: 4 }, words: "바나나 장수", text: "새 역주" } },
  termDraft: { term: "Zemurray", values: { term: "Zemurray", translation: "제머레이", aliases: "샘", kind: "person" }, was: { translation: "", aliases: "", kind: "person" } },
  lastChoice: { model: "claude-haiku-5-5", effort: "high" },
  newConversationChoice: { model: "claude-opus-5-5", effort: "xhigh" },
  principlesDraft: "1. 존댓말로 옮긴다.",
}

describe("the app's settings", () => {
  let dir: string
  let n = 0
  const fresh = () => join(dir, `${++n}`, "settings.json")
  before(() => { dir = mkdtempSync(join(tmpdir(), "fitz-settings-")) })
  after(() => rmSync(dir, { recursive: true, force: true }))

  test("with no file there is nothing set, and no file is made by asking", () => {
    const path = fresh()
    assert.deepEqual(openSettings(path).get(), NOTHING)
    assert.deepEqual(readdirSync(dir).includes(`${n}`), false)
  })

  test("what is saved is there when the file is opened again; what is not named stays", () => {
    const path = fresh()
    const settings = openSettings(path)
    assert.deepEqual(settings.save({ claudeWidth: 480 }), { ...NOTHING, claudeWidth: 480 })
    assert.deepEqual(settings.save({}), { ...NOTHING, claudeWidth: 480 })
    assert.deepEqual(settings.get(), { ...NOTHING, claudeWidth: 480 })
    assert.deepEqual(openSettings(path).get(), { ...NOTHING, claudeWidth: 480 })
    assert.deepEqual(openSettings(path).save({ claudeWidth: null }), NOTHING)
    assert.deepEqual(openSettings(path).get(), NOTHING)
    // written to a name of its own and renamed: nothing but the file is left
    assert.deepEqual(readdirSync(join(path, "..")), ["settings.json"])
  })

  test("a file that cannot be read as settings is nothing set, and said; the next save makes it whole", () => {
    for (const broken of ["{ not json", "[]", "null", JSON.stringify({ claudeWidth: "wide" }), JSON.stringify({ claudeWidth: -1 })]) {
      const path = fresh()
      openSettings(path).save({ claudeWidth: 400 })
      writeFileSync(path, broken)
      const said: string[] = []
      const settings = openSettings(path, (words) => said.push(words))
      assert.deepEqual(settings.get(), NOTHING, broken)
      assert.equal(said.length, 1, broken)
      assert.match(said[0]!, /settings/)
      settings.save({ claudeWidth: 500 })
      assert.deepEqual(openSettings(path).get(), { ...NOTHING, claudeWidth: 500 })
    }
  })

  test("every setting is kept, and one saved whole stands in place of the one before", () => {
    const path = fresh()
    openSettings(path).save(SOME)
    assert.deepEqual(openSettings(path).get(), SOME)
    // the view is one: the paragraph belongs to the chapter, and neither is kept without the other
    const view = { stage: "translate", chapterId: 5, middle: "chat", segmentId: null } as const
    assert.deepEqual(openSettings(path).save({ view }), { ...SOME, view })
    assert.deepEqual(openSettings(path).get(), { ...SOME, view })
  })

  test("one setting that cannot be read is nothing set, and said; the others stand", () => {
    const path = fresh()
    openSettings(path).save(SOME)
    writeFileSync(path, JSON.stringify({ ...SOME, sidebarOpen: "yes", view: { stage: "review", chapterId: 3 } }))
    const said: string[] = []
    const settings = openSettings(path, (words) => said.push(words))
    assert.deepEqual(settings.get(), { ...SOME, sidebarOpen: null, view: null })
    assert.equal(said.length, 1)
    assert.match(said[0]!, /sidebarOpen/)
    assert.match(said[0]!, /view/)
    // the next save leaves them out of the file
    settings.save({ claudeWidth: 500 })
    const written: Record<string, unknown> = { ...SOME, claudeWidth: 500 }
    delete written.sidebarOpen
    delete written.view
    assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), written)
  })

  test("notes being written are kept by the note, or the paragraph, they are written in: a key that names none is not read", () => {
    const path = fresh()
    openSettings(path).save({ claudeWidth: 400 })
    writeFileSync(path, JSON.stringify({ claudeWidth: 400, noteDrafts: { twelve: { text: "x", was: null } }, newNoteDrafts: { "7": { at: { start: 3, end: 9, expectVersion: 4 }, words: "", text: "" } } }))
    const said: string[] = []
    assert.deepEqual(openSettings(path, (words) => said.push(words)).get(), { ...NOTHING, claudeWidth: 400 })
    assert.match(said[0]!, /noteDrafts, newNoteDrafts/)
  })

  test("a view kept before the middle could show the conversation is nothing set", () => {
    const path = fresh()
    openSettings(path).save({ claudeWidth: 400 })
    writeFileSync(path, JSON.stringify({ claudeWidth: 400, view: { stage: "review", chapterId: 3, glossary: false, segmentId: 42 } }))
    const said: string[] = []
    assert.deepEqual(openSettings(path, (words) => said.push(words)).get(), { ...NOTHING, claudeWidth: 400 })
    assert.equal(said.length, 1)
    assert.match(said[0]!, /view/)
  })

  test("a setting this app does not know, written by a later one, is left in the file", () => {
    const path = fresh()
    openSettings(path).save({ claudeWidth: 400 })
    writeFileSync(path, JSON.stringify({ claudeWidth: 400, later: { any: "thing" } }))
    const settings = openSettings(path, () => assert.fail("nothing to say"))
    assert.deepEqual(settings.get(), { ...NOTHING, claudeWidth: 400 })
    settings.save({ claudeWidth: 420 })
    assert.deepEqual(JSON.parse(readFileSync(path, "utf8")), { claudeWidth: 420, later: { any: "thing" } })
  })
})
