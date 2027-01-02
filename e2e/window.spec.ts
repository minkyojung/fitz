// The window's frame, in a browser: nothing but the chapter scrolls, and the keys that scroll are the chapter's.
import type { Page } from "@playwright/test"

import { expect, test, ofTheRealBook } from "./server.ts"

const body = (page: Page) => page.locator("[data-body]")
const scrolled = (page: Page) => body(page).evaluate((el) => el.scrollTop)
/** A press of the key scrolls the chapter. */
async function scrolls(page: Page, key: string, why: string) {
  // back to the top, and drawn there before the key: a reset still on its way cancels the scroll the key begins
  await body(page).evaluate((el) => {
    el.scrollTop = 0
    return new Promise((drawn) => requestAnimationFrame(() => requestAnimationFrame(drawn)))
  })
  await page.keyboard.press(key)
  await expect.poll(() => scrolled(page), { message: `${key} ${why}` }).toBeGreaterThan(0)
}

/** The book on a chapter that is more than the window holds (the first may be a dedication of one line). */
async function open(page: Page, door: string) {
  await page.goto(door)
  await expect(page.locator("[data-chapter-id]").first()).toBeVisible()
  const sizes = (await page.locator("[data-chapter-id] [data-slot=sidebar-menu-badge]").allInnerTexts()).map((text) => Number(text.split("/").at(-1)))
  const long = sizes.findIndex((n) => n >= 20)
  await page.locator("[data-chapter-id] button").nth(long).click()
  await expect(page.locator("[data-segment-id]")).toHaveCount(sizes[long]!)
}

test("the chapter scrolls under the header; the window does not scroll, and no scrollbar shows", async ({ page, door }) => {
  ofTheRealBook()
  await open(page, door)
  await page.locator("[data-segment-id]").last().scrollIntoViewIfNeeded()
  await expect.poll(() => scrolled(page)).toBeGreaterThan(0)
  expect(await page.evaluate(() => [scrollY, document.documentElement.scrollHeight - innerHeight])).toEqual([0, 0])
  await expect(page.locator("header")).toBeInViewport({ ratio: 1 })
  // the style, not its width: a browser without a screen draws no scrollbar anyway
  await expect(body(page)).toHaveCSS("scrollbar-width", "none")

  // in review too, the list scrolls and shows none
  await page.locator("[data-stage=review] button").click()
  const list = page.locator("[data-review-list]")
  await expect.poll(() => list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true)
  await expect(list).toHaveCSS("scrollbar-width", "none")
  expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0)
})

test("a chapter opens at its top, and picked again goes back there", async ({ page, door }) => {
  ofTheRealBook()
  await open(page, door)
  const chapters = page.locator("[data-chapter-id] button")
  await body(page).evaluate((el) => { el.scrollTop = 600 })
  await chapters.first().click()
  await expect.poll(() => scrolled(page)).toBe(0)
  await body(page).evaluate((el) => { el.scrollTop = 600 })
  await chapters.nth(6).click()
  await expect(page.locator("[data-segment-id]").first()).toBeVisible()
  expect(await scrolled(page)).toBe(0)
})

test("the keys that scroll are the chapter's, wherever nothing else uses them", async ({ page, door }) => {
  ofTheRealBook()
  await open(page, door)
  for (const key of ["PageDown", "End", "ArrowDown", "Space"]) {
    await page.evaluate(() => (document.activeElement as HTMLElement).blur())
    await scrolls(page, key, "just opened")
  }
  await page.locator("[data-chapter-id] button").nth(6).click()
  await expect(page.locator("[data-segment-id]").first()).toBeVisible()
  await scrolls(page, "PageDown", "after a chapter is picked")
  await page.locator("[data-slot=sidebar-trigger]").click()
  await scrolls(page, "PageDown", "after a button of the header")
  await page.keyboard.press("ControlOrMeta+l")
  await expect(page.getByRole("textbox", { name: "Message Claude" })).toBeFocused()
  await page.keyboard.press("ControlOrMeta+l")
  await expect(page.locator("[data-claude]")).toHaveCount(0)
  await scrolls(page, "PageDown", "after Claude's panel is closed")
})

test("an editor, a field and a button keep their own keys", async ({ page, door }) => {
  await open(page, door)
  await page.locator("[data-side=target]").nth(1).click()
  const editor = page.locator("[contenteditable=true]")
  await expect(editor).toBeFocused()
  for (const key of ["ArrowDown", "Home", "End"]) await page.keyboard.press(key)
  await expect(editor).toBeFocused()
  await page.keyboard.press("Escape")

  await page.keyboard.press("ControlOrMeta+l")
  const composer = page.getByRole("textbox", { name: "Message Claude" })
  await expect(composer).toBeFocused()
  for (const key of ["ArrowUp", "End", "Space"]) await page.keyboard.press(key)
  await expect(composer).toBeFocused()
  await expect(composer).toHaveValue(" ")

  // Space presses the button it is on
  const trigger = page.locator("[data-slot=sidebar-trigger]")
  await trigger.focus()
  await page.keyboard.press("Space")
  await expect(page.locator("[data-slot=sidebar][data-state=collapsed]")).toHaveCount(1)
  await expect(trigger).toBeFocused()
})

test("dark is dark for the browser's own parts too, and there is no room for a window's buttons", async ({ page, door }) => {
  await page.emulateMedia({ colorScheme: "dark" })
  await open(page, door)
  const scheme = () => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)
  expect(await scheme()).toBe("dark")
  await page.emulateMedia({ colorScheme: "light" })
  await expect.poll(scheme).toBe("light")
  await page.locator("[data-slot=sidebar-trigger]").click()
  await expect(page.locator("[data-slot=sidebar][data-state=collapsed]")).toHaveCount(1)
  // room for the sidebar's trigger, back and forward, 8 px in with no window's buttons (96 px: its 8, their 100 and a
  // gap of 8, less the middle's margin and the header's own padding), and none for the buttons
  await expect(page.locator("header")).toHaveCSS("padding-left", "96px")
})

test("the header stays one line at any width: a long title ends in an ellipsis, and says itself in full on hover", async ({ page, door, sql }) => {
  const long = sql.prepare("SELECT id, title FROM chapter ORDER BY length(title) DESC LIMIT 1").get()!
  await page.goto(door)
  await page.locator(`[data-chapter-id="${long.id}"] button`).click()
  await expect(page.locator("[data-segment-id]").first()).toBeVisible()
  const title = page.locator("[data-slot=breadcrumb-page]")
  await expect(title).toHaveAttribute("title", String(long.title))
  for (const claude of [false, true]) {
    if (claude) await page.keyboard.press("ControlOrMeta+l")
    await expect(page.locator("[data-claude]")).toHaveCount(claude ? 1 : 0)
    for (const width of [1280, 1000, 900, 820, 768, 720]) {
      await page.setViewportSize({ width, height: 800 })
      const where = `${width} px${claude ? ", Claude's panel open" : ""}`
      await expect.poll(() => page.evaluate(() => {
        const header = document.querySelector("header")!.getBoundingClientRect()
        const list = document.querySelector("[data-slot=breadcrumb-list]")!.getBoundingClientRect()
        const button = document.querySelector("header button[aria-label=Claude]")!.getBoundingClientRect()
        // the book's title and the mark after it go together: no mark is left before the chapter's alone
        const crumbs = [...document.querySelectorAll("[data-slot=breadcrumb-list] > li")].map((li) => li.getBoundingClientRect().width)
        const whole = crumbs.length < 3 || (crumbs[0]! > 0) === (crumbs[1]! > 0)
        return { oneLine: list.height <= 24, inHeader: list.top >= header.top && list.bottom <= header.bottom, clearOfButton: list.right <= button.left, buttonInHeader: button.right <= header.right, whole }
      }), { message: where }).toEqual({ oneLine: true, inHeader: true, clearOfButton: true, buttonInHeader: true, whole: true })
    }
  }
  // at the narrowest, with the panel open, the title is cut short — not wrapped (waited for, as the layout above is:
  // read once, it was sometimes read before the header had settled)
  await expect.poll(() => title.evaluate((el) => el.scrollWidth > el.clientWidth), { message: "the title is cut with an ellipsis" }).toBe(true)
})
