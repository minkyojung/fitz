// The author's notes the import could not tie to a paragraph: said on the review stage, where the scan and the paragraphs
// are, and tied there to the paragraph chosen; until then listed under the paragraph guessed, saying so.
import type { DatabaseSync } from "node:sqlite"

import type { Page } from "@playwright/test"

import { expect, test, ofTheRealBook } from "./server.ts"

const unlinked = (sql: DatabaseSync) =>
  // in the order of the book, as the server lists them
  sql.prepare("SELECT n.id, n.segment_id, n.orig_quote quote, n.body_source body FROM note n JOIN segment s ON s.id = n.segment_id JOIN chapter c ON c.id = s.chapter_id WHERE n.kind = 'author' AND n.anchored = 0 ORDER BY c.idx, s.idx, n.src_start IS NULL, n.src_start, n.id").all().map((r) => ({ id: Number(r.id), segmentId: Number(r.segment_id), quote: r.quote === null ? null : String(r.quote), body: String(r.body) }))
const panel = (page: Page) => page.locator("[data-unlinked-notes]")

async function reviewChapter(page: Page, door: string, chapterId: number) {
  await page.goto(door)
  await page.locator("[data-stage=review] button").click()
  await page.locator(`[data-chapter-id="${chapterId}"] button`).click()
  await expect(page.locator("[data-scan]")).toBeVisible()
}

test("the review stage says how many author's notes are tied to no paragraph, and shows each as the book has it", async ({ page, door, sql }) => {
  ofTheRealBook()
  const notes = unlinked(sql)
  expect(notes.length).toBeGreaterThan(0)
  const chapterId = Number(sql.prepare("SELECT id FROM chapter ORDER BY idx LIMIT 1").get()!.id)
  await reviewChapter(page, door, chapterId)
  await expect(panel(page).locator("summary")).toContainText(`${notes.length} author's note${notes.length > 1 ? "s" : ""} not tied to a paragraph`)
  await panel(page).locator("summary").click()
  const shown = await panel(page).locator("[data-unlinked-note]").evaluateAll((items) =>
    items.map((el) => ({ id: Number((el as HTMLElement).dataset.unlinkedNote), quote: el.querySelector("[data-quote]")?.textContent ?? null, body: el.querySelector("[data-note-body]")?.textContent })),
  )
  expect(shown).toEqual(notes.map((n) => ({ id: n.id, quote: n.quote && `“${n.quote}”`, body: n.body })))
})

test("an author's note is tied to the paragraph chosen; it leaves the list, is listed under that paragraph, and ⌘Z unties it", async ({ page, door, sql }) => {
  ofTheRealBook()
  const [note] = unlinked(sql)
  const before = unlinked(sql).length
  // the book's third paragraph (its first chapter may be a dedication of one)
  const target = sql.prepare("SELECT s.id, s.chapter_id FROM segment s JOIN chapter c ON c.id = s.chapter_id ORDER BY c.idx, s.idx LIMIT 1 OFFSET 2").get()!
  await reviewChapter(page, door, Number(target.chapter_id))
  const row = page.locator(`[data-segment-id="${target.id}"]`)
  // chosen by its edge: a click on its words would open them for editing
  await row.click({ position: { x: 3, y: 3 } })
  await expect(row).toHaveAttribute("data-selected", "true")

  await panel(page).locator("summary").click()
  const item = panel(page).locator(`[data-unlinked-note="${note!.id}"]`)
  await item.getByRole("button", { name: "Tie to chosen paragraph" }).click()
  await expect.poll(() => sql.prepare("SELECT anchored a, segment_id s FROM note WHERE id = ?").get(note!.id)).toEqual({ a: 1, s: target.id })
  await expect(item).toHaveCount(0)
  await expect(panel(page).locator("summary")).toContainText(before > 1 ? `${before - 1} author's note` : "")

  // under that paragraph now, where its translation is written
  await page.locator("[data-stage=translate] button").click()
  await expect(page.locator(`[data-segment-id="${target.id}"] [data-notes] [data-note-id="${note!.id}"]`)).toBeVisible()

  await page.locator("header").click()
  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(() => sql.prepare("SELECT anchored a, segment_id s FROM note WHERE id = ?").get(note!.id)).toEqual({ a: 0, s: note!.segmentId })
})

test("until it is tied, an author's note is listed under the paragraph the import guessed, saying the paragraph is a guess", async ({ page, door, sql }) => {
  ofTheRealBook()
  const [note] = unlinked(sql)
  const { chapter_id } = sql.prepare("SELECT chapter_id FROM segment WHERE id = ?").get(note!.segmentId)!
  await page.goto(door)
  await page.locator(`[data-chapter-id="${chapter_id}"] button`).click()
  const item = page.locator(`[data-segment-id="${note!.segmentId}"] [data-notes] [data-note-id="${note!.id}"]`)
  await item.scrollIntoViewIfNeeded()
  await expect(item.locator("[data-note-guessed]")).toHaveText("paragraph guessed")
  // and a note tied to its paragraph says nothing of the kind
  const tied = sql.prepare("SELECT n.id FROM note n JOIN segment s ON s.id = n.segment_id WHERE n.anchored = 1 AND n.kind = 'author' AND s.chapter_id = ? LIMIT 1").get(Number(chapter_id))
  if (tied) await expect(page.locator(`[data-note-id="${tied.id}"] [data-note-guessed]`)).toHaveCount(0)
})
