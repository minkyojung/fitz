// Going to another chapter shows the one left until the one gone to is there, then that one: nothing in between — no
// placeholder for the moment its paragraphs take to come (they come in some 10–40 ms: a placeholder for that long is a
// flash). The book's first chapter, opened with nothing before it, may show one.
import type { Page } from "@playwright/test"

import { expect, test, ofTheRealBook } from "./server.ts"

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
  ofTheRealBook()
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

test("the chapter left keeps where it was read until it goes; the one gone to opens at its top", async ({ page, door, sql }) => {
  // two chapters longer than the window: the first scrolled down, then the second picked
  const [from, to] = sql.prepare("SELECT c.id FROM chapter c WHERE (SELECT COUNT(*) FROM segment s WHERE s.chapter_id = c.id) > 20 ORDER BY c.idx LIMIT 2").all().map((r) => Number(r.id))
  const firstOf = (id: number) => Number(sql.prepare("SELECT id FROM segment WHERE chapter_id = ? ORDER BY idx LIMIT 1").get(id)!.id)
  await page.goto(door)
  await page.locator(`[data-chapter-id="${from}"] button`).click()
  await expect(page.locator(`[data-segment-id="${firstOf(from!)}"]`)).toBeVisible()
  await page.locator("[data-body]").evaluate((el) => el.scrollTo({ top: 600 }))
  await expect.poll(() => page.locator("[data-body]").evaluate((el) => el.scrollTop)).toBe(600)
  // every place the chapter left is scrolled to, while it is still shown, but where it was read (the scroll event of
  // which may come late)
  await page.evaluate((left) => {
    const w = window as unknown as { tops: number[] }
    w.tops = []
    document.querySelector("[data-body]")!.addEventListener("scroll", (e) => {
      const top = (e.target as HTMLElement).scrollTop
      if (top !== 600 && document.querySelector(`[data-segment-id="${left}"]`)) w.tops.push(top)
    })
  }, firstOf(from!))
  await page.locator(`[data-chapter-id="${to}"] button`).click()
  await expect(page.locator(`[data-segment-id="${firstOf(to!)}"]`)).toBeVisible()
  expect(await page.evaluate(() => (window as unknown as { tops: number[] }).tops)).toEqual([])
  await expect.poll(() => page.locator("[data-body]").evaluate((el) => el.scrollTop)).toBe(0)
})

test("going on before the last place has come builds on it: to review, then at once to a chapter, is that chapter in review", async ({ page, door, sql }) => {
  ofTheRealBook()
  const [, id] = sql.prepare("SELECT c.id FROM chapter c WHERE EXISTS (SELECT 1 FROM segment s WHERE s.chapter_id = c.id) ORDER BY c.idx LIMIT 2").all().map((r) => Number(r.id))
  await page.goto(door)
  await expect(page.locator("[data-body] [data-segment-id]").first()).toBeVisible()
  // what review shows above its list comes slowly: the chapter is picked while the stage is still to come
  await page.route("**/api/listUnlinkedNotes", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 300))
    await route.continue()
  })
  await page.locator("[data-stage=review] button").click()
  await page.locator(`[data-chapter-id="${id}"] button`).click()
  await expect(page.locator("[data-stage=review] button")).toHaveAttribute("aria-current", "true")
  await expect(page.locator(`[data-chapter-id="${id}"] button`)).toHaveAttribute("aria-current", "true")
  await expect(page.locator("[data-scan]")).toBeVisible()
})
