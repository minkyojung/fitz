// Going to another chapter shows the one left until the one gone to is there, then that one: nothing in between — no
// placeholder for the moment its paragraphs take to come (they come in some 10–40 ms: a placeholder for that long is a
// flash). The book's first chapter, opened with nothing before it, may show one.
import type { Page } from "@playwright/test"

import { expect, test } from "./server.ts"

/** Every state the chapter's place (`place`, a selector) was in from now on, in order: its paragraphs, a placeholder,
 *  or nothing — with, in review, whether the bar of notes tied to no paragraph is there. */
async function watch(page: Page, place: string) {
  await page.evaluate((place) => {
    const w = window as unknown as { seen: string[] }
    w.seen = []
    const look = () => {
      const paragraphs = document.querySelector(`${place} [data-slot=skeleton]`) ? "placeholder" : document.querySelector(`${place} [data-segment-id]`) ? "paragraphs" : "nothing"
      const now = document.querySelector("[data-unlinked-notes]") ? `${paragraphs}, unlinked notes` : paragraphs
      if (w.seen.at(-1) !== now) w.seen.push(now)
    }
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true })
    look()
  }, place)
  return () => page.evaluate(() => (window as unknown as { seen: string[] }).seen)
}

test("going from chapter to chapter, the chapter left stays until the one gone to is there", async ({ page, door, sql }) => {
  const ids = sql.prepare("SELECT c.id FROM chapter c WHERE EXISTS (SELECT 1 FROM segment s WHERE s.chapter_id = c.id) ORDER BY c.idx LIMIT 6").all().map((r) => Number(r.id))
  await page.goto(door)
  await expect(page.locator("[data-body] [data-segment-id]").first()).toBeVisible()
  for (const id of [...ids.slice(1), ids[0]!]) {
    const seen = await watch(page, "[data-body]")
    await page.locator(`[data-chapter-id="${id}"] button`).click()
    await expect(page.locator(`[data-chapter-id="${id}"] button`)).toHaveAttribute("aria-current", "true")
    await expect(page.locator(`[data-body] [data-segment-id]`).first()).toBeVisible()
    expect(await seen(), `to chapter ${id}`).toEqual(["paragraphs"])
  }
})

test("in review too: the chapter left, its list and the notes above it, stay until the one gone to is there", async ({ page, door, sql }) => {
  const ids = sql.prepare("SELECT c.id FROM chapter c WHERE EXISTS (SELECT 1 FROM segment s WHERE s.chapter_id = c.id) ORDER BY c.idx LIMIT 6").all().map((r) => Number(r.id))
  const unlinked = sql.prepare("SELECT 1 FROM note WHERE kind = 'author' AND anchored = 0").get() ? ", unlinked notes" : ""
  await page.goto(door)
  await page.locator("[data-stage=review] button").click()
  await expect(page.locator("[data-review-list] [data-segment-id]").first()).toBeVisible()
  if (unlinked) await expect(page.locator("[data-unlinked-notes]")).toBeVisible()
  for (const id of [...ids.slice(1), ids[0]!]) {
    const seen = await watch(page, "[data-review-list]")
    await page.locator(`[data-chapter-id="${id}"] button`).click()
    await expect(page.locator(`[data-chapter-id="${id}"] button`)).toHaveAttribute("aria-current", "true")
    await expect(page.locator(`[data-review-list] [data-segment-id]`).first()).toBeVisible()
    expect(await seen(), `to chapter ${id}`).toEqual([`paragraphs${unlinked}`])
  }
})
