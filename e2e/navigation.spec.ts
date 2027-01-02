// Back and forward through where the translator has been in the window, as a browser goes: ⌘[ and ⌘]. The rules
// (what is a place, what is let go) are tested in app/src/lib/nav-history.test.ts; here, that the window goes there.
import type { Page } from "@playwright/test"

import { expect, test, ofTheRealBook } from "./server.ts"

const back = (page: Page) => page.keyboard.press("ControlOrMeta+BracketLeft")
const forward = (page: Page) => page.keyboard.press("ControlOrMeta+BracketRight")
/** What the middle shows, by the header's last crumb: a chapter's title, or "Glossary". */
const shows = (page: Page, title: string) => expect(page.locator("header [data-slot=breadcrumb-page]")).toHaveText(title)

test("back and forward go through the chapters and the glossary gone to, each where it was left", async ({ page, door, sql }) => {
  ofTheRealBook()
  const chapters = sql.prepare("SELECT c.id, c.title, count(s.id) n FROM chapter c JOIN segment s ON s.chapter_id = c.id GROUP BY c.id ORDER BY c.idx").all().map((r) => ({ id: Number(r.id), title: String(r.title), n: Number(r.n) }))
  const first = chapters[0]!
  // one long enough to be read some way into
  const long = chapters.find((c) => c.n > 20 && c.id !== first.id)!
  const third = chapters.find((c) => c.id !== first.id && c.id !== long.id)!
  const deep = Number(sql.prepare("SELECT id FROM segment WHERE chapter_id = ? ORDER BY idx LIMIT 1 OFFSET 15").get(long.id)!.id)

  await page.goto(door)
  await shows(page, first.title)
  // nowhere to go yet
  await back(page)
  await shows(page, first.title)

  // to the long chapter, read some way into it, then to the glossary
  await page.locator(`[data-chapter-id="${long.id}"] button`).click()
  await shows(page, long.title)
  await page.locator(`[data-segment-id="${deep}"]`).evaluate((el) => el.scrollIntoView({ block: "start" }))
  await page.getByRole("button", { name: /^Glossary/ }).click()
  await shows(page, "Glossary")

  // back: the long chapter, where it was being read; back again: the first
  await back(page)
  await shows(page, long.title)
  await expect(page.locator(`[data-segment-id="${deep}"]`)).toBeInViewport()
  await back(page)
  await shows(page, first.title)
  await back(page)
  await shows(page, first.title)

  // forward again, to the end and no further
  await forward(page)
  await shows(page, long.title)
  await expect(page.locator(`[data-segment-id="${deep}"]`)).toBeInViewport()
  await forward(page)
  await shows(page, "Glossary")
  await forward(page)
  await shows(page, "Glossary")

  // gone somewhere after going back: what was forward is let go
  await back(page)
  await shows(page, long.title)
  await page.locator(`[data-chapter-id="${third.id}"] button`).click()
  await shows(page, third.title)
  await forward(page)
  await shows(page, third.title)
  await back(page)
  await shows(page, long.title)
})

test("the buttons beside the window's go back and forward as the keys do, and only where there is somewhere to go", async ({ page, door, sql }) => {
  const [first, second] = sql.prepare("SELECT id, title FROM chapter ORDER BY idx LIMIT 2").all().map((r) => ({ id: Number(r.id), title: String(r.title) }))
  const backButton = page.getByRole("button", { name: "Back", exact: true })
  const forwardButton = page.getByRole("button", { name: "Forward", exact: true })
  await page.goto(door)
  await shows(page, first!.title)
  await expect(backButton).toBeDisabled()
  await expect(forwardButton).toBeDisabled()
  await page.locator(`[data-chapter-id="${second!.id}"] button`).click()
  await expect(backButton).toBeEnabled()
  await backButton.click()
  await shows(page, first!.title)
  await expect(backButton).toBeDisabled()
  await expect(forwardButton).toBeEnabled()
  // with the sidebar away, they are after its trigger, and still go
  await page.locator("[data-slot=sidebar-trigger]").click()
  await expect(page.locator("[data-slot=sidebar][data-state=collapsed]")).toHaveCount(1)
  await forwardButton.click()
  await shows(page, second!.title)
  await expect(forwardButton).toBeDisabled()
})

test("the stages are places too; the keys work while a paragraph is being written", async ({ page, door, sql }) => {
  ofTheRealBook()
  const first = sql.prepare("SELECT id, title FROM chapter ORDER BY idx LIMIT 1").get()!
  await page.goto(door)
  await shows(page, String(first.title))
  await page.locator("[data-stage=review] button").click()
  await expect(page.locator("[data-scan]")).toHaveCount(1)
  await back(page)
  await expect(page.locator("[data-scan]")).toHaveCount(0)
  await expect(page.locator("[data-stage=translate] button")).toHaveAttribute("aria-current", "true")
  // from inside an editor, as ⌘L is
  await page.locator("[data-segment-id] [data-side=target]").first().click()
  await expect(page.locator("[contenteditable=true]")).toBeFocused()
  await forward(page)
  await expect(page.locator("[data-scan]")).toHaveCount(1)
})
