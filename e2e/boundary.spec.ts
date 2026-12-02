// A part of the window that breaks as it is drawn keeps it to itself: the rest goes on, and the part can be drawn again.
// The parts are broken on purpose (`globalThis.fitzBreak`, app/src/components/boundary.tsx); React says what it caught in
// the console, which is how it reaches the log.
import type { Page } from "@playwright/test"

import { expect, test } from "./server.ts"

const breakPart = (page: Page, name: string | null) => page.evaluate((n) => { (globalThis as { fitzBreak?: string | null }).fitzBreak = n }, name)
const fallback = (page: Page, name: string) => page.locator(`[data-boundary="${name}"]`)

/** What React said of the broken part, and nothing else, is what the console holds; then it is let go. */
function caught(complaints: string[], name: string) {
  expect(complaints.length).toBeGreaterThan(0)
  expect(complaints.every((c) => c.includes(`the ${name} was broken on purpose`) || /The above error occurred/.test(c))).toBe(true)
  complaints.length = 0
}

test("a chapter that breaks leaves the sidebar and the header working; it is drawn again, or another is opened", async ({ page, door, sql, complaints }) => {
  const [first, second] = sql.prepare("SELECT id FROM chapter ORDER BY idx LIMIT 2").all().map((c) => Number(c.id))
  await page.goto(door)
  await expect(page.locator("[data-segment-id]").first()).toBeVisible()

  await breakPart(page, "body")
  await page.locator(`[data-chapter-id="${second}"] button`).click()
  await expect(fallback(page, "body")).toContainText("This part of the book could not be shown")
  await expect(page.locator("[data-segment-id]")).toHaveCount(0)
  await expect(page.locator(`[data-chapter-id="${first}"]`)).toBeVisible()
  await expect(page.locator("header")).toBeVisible()
  caught(complaints, "body")

  // drawn again once whatever broke it is gone
  await breakPart(page, null)
  await fallback(page, "body").getByRole("button", { name: "Try again" }).click()
  await expect(fallback(page, "body")).toHaveCount(0)
  await expect(page.locator("[data-segment-id]").first()).toBeVisible()

  // broken again, and left for another chapter: that one is drawn afresh
  await breakPart(page, "body")
  await page.locator(`[data-chapter-id="${first}"] button`).click()
  await expect(fallback(page, "body")).toBeVisible()
  caught(complaints, "body")
  await breakPart(page, null)
  await page.locator(`[data-chapter-id="${second}"] button`).click()
  await expect(fallback(page, "body")).toHaveCount(0)
  await expect(page.locator("[data-segment-id]").first()).toBeVisible()
})

test("a sidebar that breaks leaves the chapter on screen", async ({ page, door, complaints }) => {
  await page.addInitScript(() => { (globalThis as { fitzBreak?: string }).fitzBreak = "sidebar" })
  await page.goto(door)
  await expect(fallback(page, "sidebar")).toContainText("The sidebar could not be shown")
  await expect(page.locator("[data-segment-id]").first()).toBeVisible()
  caught(complaints, "sidebar")
})

test("Claude's panel that breaks leaves the book on screen", async ({ page, door, complaints }) => {
  await page.addInitScript(() => { (globalThis as { fitzBreak?: string }).fitzBreak = "claude" })
  await page.goto(door)
  await expect(page.locator("[data-segment-id]").first()).toBeVisible()
  await page.keyboard.press("ControlOrMeta+l")
  await expect(fallback(page, "claude")).toContainText("Claude's panel could not be shown")
  await expect(page.locator("[data-segment-id]").first()).toBeVisible()
  caught(complaints, "claude")
})

test("whatever breaks outside the parts leaves a way back to the book", async ({ page, door, complaints }) => {
  await page.addInitScript(() => { (globalThis as { fitzBreak?: string }).fitzBreak = "window" })
  await page.goto(door)
  await expect(fallback(page, "window")).toContainText("fitz could not show the book")
  caught(complaints, "window")
  await breakPart(page, null)
  await fallback(page, "window").getByRole("button", { name: "Try again" }).click()
  await expect(page.locator("[data-segment-id]").first()).toBeVisible()
})
