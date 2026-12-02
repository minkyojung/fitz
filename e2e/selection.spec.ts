// Words chosen in a paragraph's read view bring a bar over them, with what can be done with them there: from the source,
// put them in the glossary.
import type { DatabaseSync } from "node:sqlite"

import type { Page } from "@playwright/test"

import { expect, test } from "./server.ts"

const bar = (page: Page) => page.locator("[data-selection-bar]")
const inGlossary = (sql: DatabaseSync, term: string) => sql.prepare("SELECT term, translation, kind FROM glossary WHERE term = ? COLLATE NOCASE").get(term) ?? null

/** A word of the paragraph's source that the glossary does not hold, and one it does (as written in the text). */
function words(sql: DatabaseSync) {
  const terms = new Set(sql.prepare("SELECT lower(term) t FROM glossary").all().map((r) => String(r.t)))
  for (const s of sql.prepare("SELECT s.id, s.chapter_id, s.source_text FROM segment s JOIN chapter c ON c.id = s.chapter_id ORDER BY c.idx, s.idx").all()) {
    const text = String(s.source_text)
    const fresh = text.match(/\b[A-Z][a-z]{6,}\b/g)?.find((w) => !terms.has(w.toLowerCase()) && !/[A-Za-z]/.test(text[text.indexOf(w) - 1] ?? " "))
    const known = [...terms].map((t) => text.match(new RegExp(`\\b${t.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i"))?.[0]).find((w) => w && !/\s/.test(w))
    if (fresh && known) return { id: Number(s.id), chapterId: Number(s.chapter_id), fresh, known }
  }
  throw new Error("no paragraph with both a new word and a known term")
}

/** Choose the word as a person does: a double-click, or — on a term, whose click opens its form — a drag over it. */
async function choose(page: Page, segmentId: number, word: string, by: "double-click" | "drag" = "double-click") {
  const at = await page.locator(`[data-segment-id="${segmentId}"] [data-side=source] .reading`).evaluate((root, w) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      const i = node.data.search(new RegExp(`\\b${w}\\b`))
      if (i === -1) continue
      const range = document.createRange()
      range.setStart(node, i)
      range.setEnd(node, i + w.length)
      const r = range.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2, left: r.left, right: r.right }
    }
    return null
  }, word)
  expect(at, `${word} is on the screen`).not.toBeNull()
  if (by === "double-click") return page.mouse.dblclick(at!.x, at!.y)
  await page.mouse.move(at!.left + 1, at!.y)
  await page.mouse.down()
  await page.mouse.move(at!.right + 1, at!.y, { steps: 4 })
  await page.mouse.up()
}

test("a word chosen in the source is put in the glossary from the bar over it, marked at once, and ⌘Z takes it back", async ({ page, door, sql }) => {
  const { id, chapterId, fresh } = words(sql)
  await page.goto(door)
  await page.locator(`[data-chapter-id="${chapterId}"] button`).click()
  const row = page.locator(`[data-segment-id="${id}"]`)
  await row.scrollIntoViewIfNeeded()
  expect(inGlossary(sql, fresh)).toBeNull()

  await choose(page, id, fresh)
  await expect(bar(page)).toBeVisible()
  expect(await page.evaluate(() => window.getSelection()?.toString().trim())).toBe(fresh)
  await bar(page).getByRole("button", { name: "Add to glossary" }).click()
  await expect.poll(() => inGlossary(sql, fresh)).toEqual({ term: fresh, translation: "", kind: "other" })
  await expect(bar(page)).toHaveCount(0)
  await expect(row.locator("[data-side=source] [data-term]", { hasText: fresh })).not.toHaveCount(0)

  await page.locator("header").click()
  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(() => inGlossary(sql, fresh)).toBeNull()
})

test("a term the glossary holds says so; the bar goes with Escape, and with the choice", async ({ page, door, sql }) => {
  const { id, chapterId, known } = words(sql)
  await page.goto(door)
  await page.locator(`[data-chapter-id="${chapterId}"] button`).click()
  await page.locator(`[data-segment-id="${id}"]`).scrollIntoViewIfNeeded()

  await choose(page, id, known, "drag")
  await expect(bar(page)).toBeVisible()
  await expect(bar(page).getByRole("button", { name: "In glossary" })).toBeDisabled()
  await page.keyboard.press("Escape")
  await expect(bar(page)).toHaveCount(0)

  // chosen anew (a press inside words still chosen would drag them, not choose)
  await page.evaluate(() => window.getSelection()?.removeAllRanges())
  await choose(page, id, known, "drag")
  await expect(bar(page)).toBeVisible()
  await page.evaluate(() => window.getSelection()?.removeAllRanges())
  await expect(bar(page)).toHaveCount(0)
})

test("words chosen across two paragraphs, or in an editor, bring no bar", async ({ page, door, sql }) => {
  const [a, b] = sql.prepare("SELECT s.id, s.chapter_id FROM segment s WHERE s.chapter_id = (SELECT chapter_id FROM segment WHERE target_doc IS NOT NULL ORDER BY id LIMIT 1) ORDER BY s.idx LIMIT 2").all().map((r) => ({ id: Number(r.id), chapterId: Number(r.chapter_id) }))
  await page.goto(door)
  await page.locator(`[data-chapter-id="${a!.chapterId}"] button`).click()
  await expect(page.locator(`[data-segment-id="${b!.id}"]`)).toBeVisible()

  // from the first paragraph's source into the second's, then let go
  const from = await page.locator(`[data-segment-id="${a!.id}"] [data-side=source] .reading`).boundingBox()
  const to = await page.locator(`[data-segment-id="${b!.id}"] [data-side=source] .reading`).boundingBox()
  await page.mouse.move(from!.x + 2, from!.y + 6)
  await page.mouse.down()
  await page.mouse.move(to!.x + 40, to!.y + 6, { steps: 5 })
  await page.mouse.up()
  expect(await page.evaluate(() => window.getSelection()?.toString().length)).toBeGreaterThan(0)
  await expect(bar(page)).toHaveCount(0)

  // in an editor: its own words, its own keys (the choice is let go first: a click with words chosen opens no editor)
  await page.evaluate(() => window.getSelection()?.removeAllRanges())
  const target = sql.prepare("SELECT id FROM segment WHERE chapter_id = ? AND target_doc IS NOT NULL ORDER BY idx LIMIT 1").get(a!.chapterId)!
  await page.locator(`[data-segment-id="${target.id}"] [data-side=target]`).click()
  await expect(page.locator("[contenteditable=true]")).toBeFocused()
  await page.keyboard.press("ControlOrMeta+a")
  await expect(bar(page)).toHaveCount(0)
})
