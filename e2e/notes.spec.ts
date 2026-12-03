// A chapter's notes in its translations: each marked where its words are now — a number for an author's, a star for the
// translator's, faint at the end for one not placed or whose words are gone — and not a character added to the text.
import type { Page } from "@playwright/test"

import { notesOf } from "../shared/note-marks.ts"
import type { Note, Segment } from "../shared/protocol.ts"
import { expect, test } from "./server.ts"

/** The marks of each translated paragraph of the chapter, as the screen shows them, in order. */
const marksOnScreen = (page: Page) =>
  page.locator("[data-segment-id]").evaluateAll((rows) =>
    rows.map((row) => ({
      id: Number((row as HTMLElement).dataset.segmentId),
      marks: [...row.querySelectorAll<HTMLElement>("[data-side=target] [data-note-mark]")].map((m) => `${m.dataset.label}${m.dataset.pending !== undefined ? "?" : ""}`),
    })),
  )

/** What the screen should show, by the notes as the server gives them: marks at one place are one mark. */
async function expectedMarks(api: (name: string, params: unknown) => Promise<{ body: unknown }>, chapterId: number) {
  const segments = (await api("listSegments", { chapterId })).body as Segment[]
  const notes = (await api("listNotes", { chapterId })).body as Note[]
  const laid = notesOf(segments.map((s) => ({ id: s.id, target: s.targetDoc })), notes)
  return segments.map((s) => {
    const at = new Map<number, { label: string; pending: boolean }[]>()
    for (const p of laid.get(s.id)!.points) at.set(p.at, [...(at.get(p.at) ?? []), p.value])
    return { id: s.id, marks: [...at.values()].map((ms) => {
      const placed = ms.filter((m) => !m.pending).map((m) => m.label)
      const pending = ms.filter((m) => m.pending).map((m) => m.label)
      return placed.length ? `${placed.join(",")}${pending.length ? `·(${pending.join(",")})` : ""}` : `${pending.join(",")}?`
    }) }
  })
}

test("a chapter's notes are marked in its translations as the book holds them, and the text is the text", async ({ page, door, api, sql }) => {
  // the chapter with the most notes placed in its translations
  const chapterId = Number(sql.prepare("SELECT s.chapter_id c FROM note n JOIN segment s ON s.id = n.segment_id WHERE n.tgt_exact IS NOT NULL GROUP BY c ORDER BY count(*) DESC LIMIT 1").get()!.c)
  const expected = await expectedMarks(api, chapterId)
  expect(expected.some((row) => row.marks.length), `chapter ${chapterId} has notes to mark`).toBe(true)

  await page.goto(door)
  await page.locator(`[data-chapter-id="${chapterId}"] button`).click()
  await expect(page.locator("[data-segment-id]")).toHaveCount(expected.length)
  expect(await marksOnScreen(page)).toEqual(expected)

  // not a character more: what the screen holds of each translation is its text
  const segments = (await api("listSegments", { chapterId })).body as Segment[]
  const shown = await page.locator("[data-segment-id]").evaluateAll((rows) => rows.map((row) => [...row.querySelectorAll("[data-side=target] p")].map((p) => p.textContent).join("\n")))
  expect(shown).toEqual(segments.map((s) => s.targetText ?? ""))
})

test("a note whose words are gone from a rewritten translation is pending at its end, faint; undone, it is back where it was", async ({ page, door, api, sql }) => {
  const placed = sql.prepare("SELECT n.id, n.segment_id, s.chapter_id, n.tgt_exact FROM note n JOIN segment s ON s.id = n.segment_id WHERE n.tgt_exact IS NOT NULL AND n.kind = 'author' AND s.target_doc IS NOT NULL ORDER BY n.id LIMIT 1").get()!
  const segment = ((await api("listSegments", { chapterId: placed.chapter_id })).body as Segment[]).find((s) => s.id === placed.segment_id)!
  await page.goto(door)
  await page.locator(`[data-chapter-id="${placed.chapter_id}"] button`).click()
  const mark = page.locator(`[data-segment-id="${placed.segment_id}"] [data-side=target] [data-note-mark~="${placed.id}"]`)
  await expect(mark).not.toHaveAttribute("data-pending")

  const rewritten = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "다시 쓴 번역." }] }] }
  expect((await api("updateSegment", { id: segment.id, patch: { targetDoc: rewritten }, expectVersion: segment.version })).status).toBe(200)
  await expect(mark).toHaveAttribute("data-pending", "")
  expect(await marksOnScreen(page)).toEqual(await expectedMarks(api, Number(placed.chapter_id)))

  expect((await api("undo", {})).status).toBe(200)
  await expect(mark).not.toHaveAttribute("data-pending")
})

// ── the list of a paragraph's notes, under its translation ──

const noteRow = (page: Page, id: number) => page.locator(`[data-notes] [data-note-id="${id}"]`)
const box = (page: Page, id: number) => noteRow(page, id).locator("textarea")
const bodyOf = (sql: import("node:sqlite").DatabaseSync, id: number) => sql.prepare("SELECT body_target FROM note WHERE id = ?").get(id)?.body_target ?? null
async function openChapterOf(page: Page, door: string, sql: import("node:sqlite").DatabaseSync, noteId: number) {
  const { chapter_id } = sql.prepare("SELECT s.chapter_id FROM note n JOIN segment s ON s.id = n.segment_id WHERE n.id = ?").get(noteId)!
  await page.goto(door)
  await page.locator(`[data-chapter-id="${chapter_id}"] button`).click()
  await noteRow(page, noteId).scrollIntoViewIfNeeded()
}

test("a paragraph's notes are listed under its translation in the order they are marked, each saying where it is", async ({ page, door, api, sql }) => {
  const chapterId = Number(sql.prepare("SELECT s.chapter_id c FROM note n JOIN segment s ON s.id = n.segment_id WHERE n.tgt_exact IS NOT NULL GROUP BY c ORDER BY count(*) DESC LIMIT 1").get()!.c)
  const segments = (await api("listSegments", { chapterId })).body as Segment[]
  const laid = notesOf(segments.map((s) => ({ id: s.id, target: s.targetDoc })), (await api("listNotes", { chapterId })).body as Note[])
  await page.goto(door)
  await page.locator(`[data-chapter-id="${chapterId}"] button`).click()
  await expect(page.locator("[data-segment-id]")).toHaveCount(segments.length)
  const listed = await page.locator("[data-segment-id]").evaluateAll((rows) =>
    rows.map((row) => [...row.querySelectorAll<HTMLElement>("[data-notes] [data-note-id]")].map((li) => ({
      id: Number(li.dataset.noteId),
      label: li.querySelector("[data-note-label]")?.textContent,
      place: li.querySelector("[data-note-place]")?.textContent,
      source: li.querySelector("[data-note-source]")?.textContent ?? null,
    }))),
  )
  expect(listed).toEqual(segments.map((s) => laid.get(s.id)!.notes.map((n) => ({
    id: n.note.id,
    label: n.label,
    place: n.at !== null ? `“${n.note.targetAnchor!.exact}”` : n.lost ? "words gone" : "not placed",
    source: n.note.kind === "author" ? n.note.bodySource : null,
  }))))
  // a paragraph without notes has no list
  const bare = segments.find((s) => !laid.get(s.id)!.notes.length)
  if (bare) await expect(page.locator(`[data-segment-id="${bare.id}"] [data-notes]`)).toHaveCount(0)
})

test("an author's note is translated in its box: saved on leaving it and with ⌘Enter, dropped with Escape, taken back with ⌘Z", async ({ page, door, sql }) => {
  const { id } = sql.prepare("SELECT n.id FROM note n JOIN segment s ON s.id = n.segment_id WHERE n.kind = 'author' AND n.body_target IS NULL AND s.target_doc IS NOT NULL ORDER BY n.id LIMIT 1").get()!
  const noteId = Number(id)
  await openChapterOf(page, door, sql, noteId)
  await expect(box(page, noteId)).toHaveValue("")

  await box(page, noteId).click()
  await page.keyboard.insertText("저자 주 번역")
  await page.locator("header").click()
  await expect.poll(() => bodyOf(sql, noteId)).toBe("저자 주 번역")

  await box(page, noteId).click()
  await page.keyboard.press("End")
  await page.keyboard.insertText(", 둘째")
  await page.keyboard.press("ControlOrMeta+Enter")
  await expect.poll(() => bodyOf(sql, noteId)).toBe("저자 주 번역, 둘째")
  await expect(box(page, noteId)).not.toBeFocused()

  await box(page, noteId).click()
  await page.keyboard.insertText(" 버릴 글")
  await page.keyboard.press("Escape")
  await expect(box(page, noteId)).toHaveValue("저자 주 번역, 둘째")
  await expect(box(page, noteId)).not.toBeFocused()
  await page.waitForTimeout(300)
  expect(bodyOf(sql, noteId)).toBe("저자 주 번역, 둘째")

  // ⌘Z outside the box is the book's
  await page.locator("header").click()
  await page.keyboard.press("ControlOrMeta+z")
  await expect(box(page, noteId)).toHaveValue("저자 주 번역")
  await page.keyboard.press("ControlOrMeta+z")
  await expect(box(page, noteId)).toHaveValue("")
  expect(bodyOf(sql, noteId)).toBeNull()
})

test("a translator's note is changed and taken away, and ⌘Z brings it back; it cannot be emptied — it says so", async ({ page, door, sql }) => {
  const { id, body_target } = sql.prepare("SELECT n.id, n.body_target FROM note n WHERE n.kind = 'translator' ORDER BY n.id LIMIT 1").get()!
  const noteId = Number(id)
  const was = String(body_target)
  await openChapterOf(page, door, sql, noteId)
  await expect(box(page, noteId)).toHaveValue(was)

  await box(page, noteId).click()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.insertText("고친 역주")
  await page.locator("header").click()
  await expect.poll(() => bodyOf(sql, noteId)).toBe("고친 역주")

  // emptied: not saved, the text it had is back, and why is said
  await box(page, noteId).click()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.press("Delete")
  await page.locator("header").click()
  await expect(noteRow(page, noteId).locator("[data-note-problem]")).toContainText("can't be empty")
  await expect(box(page, noteId)).toHaveValue("고친 역주")
  expect(bodyOf(sql, noteId)).toBe("고친 역주")

  await noteRow(page, noteId).getByRole("button", { name: "Delete note" }).click()
  await expect(noteRow(page, noteId)).toHaveCount(0)
  await expect.poll(() => sql.prepare("SELECT count(*) n FROM note WHERE id = ?").get(noteId)!.n).toBe(0)

  await page.locator("header").click()
  await page.keyboard.press("ControlOrMeta+z")
  await expect(box(page, noteId)).toHaveValue("고친 역주")
  await page.keyboard.press("ControlOrMeta+z")
  await expect(box(page, noteId)).toHaveValue(was)
  expect(bodyOf(sql, noteId)).toBe(was)
})

test("a note changed elsewhere while it is being written loses nothing: the reason is said, and saving again puts it on top", async ({ page, door, api, sql, complaints }) => {
  const { id } = sql.prepare("SELECT n.id FROM note n JOIN segment s ON s.id = n.segment_id WHERE n.kind = 'author' AND n.body_target IS NULL AND s.target_doc IS NOT NULL ORDER BY n.id DESC LIMIT 1").get()!
  const noteId = Number(id)
  await openChapterOf(page, door, sql, noteId)
  await box(page, noteId).click()
  await page.keyboard.insertText("내 번역")

  // another writer, meanwhile
  expect((await api("setNoteBody", { id: noteId, body: "다른 쪽 번역", was: null })).status).toBe(200)
  await page.waitForTimeout(500)
  await expect(box(page, noteId)).toHaveValue("내 번역")

  await page.locator("header").click()
  await expect(noteRow(page, noteId).locator("[data-note-problem]")).toContainText("다른 쪽 번역")
  await expect(box(page, noteId)).toHaveValue("내 번역")
  expect(bodyOf(sql, noteId)).toBe("다른 쪽 번역")
  // the refusal, as the browser logs it, and nothing else
  expect(complaints).toEqual([expect.stringContaining("409")])
  complaints.length = 0

  await box(page, noteId).click()
  await page.keyboard.press("ControlOrMeta+Enter")
  await expect.poll(() => bodyOf(sql, noteId)).toBe("내 번역")
  await expect(noteRow(page, noteId).locator("[data-note-problem]")).toHaveCount(0)
})

test("the notes of an untranslated paragraph are listed all the same", async ({ page, door, sql }) => {
  // #104 was placed in a translation the paragraph no longer has
  await openChapterOf(page, door, sql, 104)
  const { segment_id } = sql.prepare("SELECT segment_id FROM note WHERE id = 104").get()!
  await expect(page.locator(`[data-segment-id="${segment_id}"] [data-side=target]`)).toHaveText("Not translated")
  await expect(noteRow(page, 104).locator("[data-note-place]")).toHaveText("words gone")
  await expect(box(page, 104)).toBeVisible()
})
