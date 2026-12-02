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
