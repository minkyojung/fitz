// Notes written and not yet saved: kept once the keys are still, their going at once, and only what is something.
import assert from "node:assert/strict"
import { test } from "node:test"

import type { Settings } from "@shared/protocol.ts"

import { draftStore } from "./drafts.ts"

type Kept = Pick<Settings, "noteDrafts" | "newNoteDrafts" | "termDraft" | "principlesDraft">
const at = { start: 3, end: 9, expectVersion: 4 }

function kept(from: Kept = { noteDrafts: null, newNoteDrafts: null, termDraft: null, principlesDraft: null }) {
  const saves: Partial<Kept>[] = []
  return { saves, store: draftStore(from, (some) => saves.push(some), { wait: 300, textMax: 20, wordsMax: 4, principlesMax: 10 }) }
}

test("what was kept is there to open on, by the note and by the paragraph", () => {
  const { store, saves } = kept({ noteDrafts: { "12": { text: "고치는 중", was: "역주" } }, newNoteDrafts: { "7": { at, words: "장수", text: "새 역주" } }, termDraft: null, principlesDraft: null })
  assert.deepEqual(store.note(12), { text: "고치는 중", was: "역주" })
  assert.equal(store.note(13), undefined)
  assert.deepEqual(store.newNote(7), { at, words: "장수", text: "새 역주" })
  assert.equal(store.newNote(8), undefined)
  assert.deepEqual(saves, [])
})

test("written: kept once the keys are still, all the notes together; saved or let go: at once", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const { store, saves } = kept()
  store.setNote(12, { text: "고", was: "역주" })
  store.setNote(12, { text: "고치", was: "역주" })
  store.setNewNote(7, { at, words: "장수", text: "새" })
  assert.deepEqual(saves, [])
  t.mock.timers.tick(300)
  assert.deepEqual(saves, [{ noteDrafts: { "12": { text: "고치", was: "역주" } }, newNoteDrafts: { "7": { at, words: "장수", text: "새" } }, termDraft: null, principlesDraft: null }])
  store.setNote(12, null)
  assert.deepEqual(saves.at(-1), { noteDrafts: null, newNoteDrafts: { "7": { at, words: "장수", text: "새" } }, termDraft: null, principlesDraft: null })
  store.setNewNote(7, null)
  assert.deepEqual(saves.at(-1), { noteDrafts: null, newNoteDrafts: null, termDraft: null, principlesDraft: null })
  t.mock.timers.tick(300)
  assert.equal(saves.length, 3)
})

test("what is kept is cut to the most that is kept", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const { store, saves } = kept()
  store.setNote(1, { text: "가".repeat(30), was: null })
  store.setNewNote(2, { at, words: "바나나 장수", text: "나".repeat(30) })
  store.keepNow()
  assert.deepEqual(saves, [{ noteDrafts: { "1": { text: "가".repeat(20), was: null } }, newNoteDrafts: { "2": { at, words: "바나나 ", text: "나".repeat(20) } }, termDraft: null, principlesDraft: null }])
})

test("a new note with nothing but spaces in it is shown while it is written, and not kept", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const { store, saves } = kept({ noteDrafts: null, newNoteDrafts: { "7": { at, words: "장수", text: "새 역주" } }, termDraft: null, principlesDraft: null })
  store.setNewNote(7, { at, words: "장수", text: "  " })
  assert.deepEqual(store.newNote(7), { at, words: "장수", text: "  " })
  assert.deepEqual(saves, [{ noteDrafts: null, newNoteDrafts: null, termDraft: null, principlesDraft: null }])
})

test("as the page goes, what waits for the keys is kept now; nothing changed, nothing is", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const { store, saves } = kept()
  store.keepNow()
  assert.deepEqual(saves, [])
  store.setNote(40, { text: "", was: "Translation" })
  store.keepNow()
  assert.deepEqual(saves, [{ noteDrafts: { "40": { text: "", was: "Translation" } }, newNoteDrafts: null, termDraft: null, principlesDraft: null }])
  t.mock.timers.tick(300)
  store.keepNow()
  assert.equal(saves.length, 1)
})

test("a term's form being filled in is one: kept as notes are, and read as the form opens", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const zemurray = { term: "Zemurray", values: { term: "Zemurray", translation: "제머레이", aliases: "", kind: "person" as const }, was: null }
  const { store, saves } = kept({ noteDrafts: null, newNoteDrafts: null, termDraft: zemurray, principlesDraft: null })
  assert.deepEqual(store.term(), zemurray)
  store.setTerm({ ...zemurray, values: { ...zemurray.values, aliases: "샘" } })
  assert.deepEqual(saves, [])
  t.mock.timers.tick(300)
  assert.deepEqual(saves, [{ noteDrafts: null, newNoteDrafts: null, termDraft: { ...zemurray, values: { ...zemurray.values, aliases: "샘" } }, principlesDraft: null }])
  store.setTerm(null)
  assert.deepEqual(saves.at(-1), { noteDrafts: null, newNoteDrafts: null, termDraft: null, principlesDraft: null })
  assert.equal(store.term(), null)
})

test("the principles being written are kept as notes are, cut to the most kept, and read as they open", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] })
  const { store, saves } = kept({ noteDrafts: null, newNoteDrafts: null, termDraft: null, principlesDraft: "1. 존댓말" })
  assert.equal(store.principles(), "1. 존댓말")
  store.setPrinciples("1. 존댓말로 옮긴다. 숫자는 아라비아 숫자로.")
  assert.deepEqual(saves, [])
  t.mock.timers.tick(300)
  assert.deepEqual(saves, [{ noteDrafts: null, newNoteDrafts: null, termDraft: null, principlesDraft: "1. 존댓말로 옮긴" }])
  // saved, or let go: at once
  store.setPrinciples(null)
  assert.deepEqual(saves.at(-1), { noteDrafts: null, newNoteDrafts: null, termDraft: null, principlesDraft: null })
  assert.equal(store.principles(), null)
})

test("what is said of the new notes is heard: a change, and which paragraph's is being written in the bar", () => {
  const { store } = kept()
  let heard = 0
  const stop = store.subscribe(() => heard++)
  const shown = store.newNote(7)
  store.setNewNote(7, { at, words: "장수", text: "새" })
  assert.notEqual(store.newNote(7), shown)
  store.setWriting(7)
  assert.equal(store.writing(), 7)
  store.setWriting(null)
  assert.equal(heard, 3)
  stop()
  store.setNewNote(7, null)
  assert.equal(heard, 3)
  // a note's words are read once, as its field opens: they are not heard
  store.setNote(12, { text: "x", was: null })
  assert.equal(heard, 3)
})
