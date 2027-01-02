// Where the translator was and how the window was laid out are the server's (docs/view-state.md): a reload, or a window
// that never saw this one — another launch, as far as a browser knows — opens as the window was left.
import type { Page } from "@playwright/test"

import { expect, test, ofTheRealBook } from "./server.ts"

/** What the window shows: which stage, chapter and middle, whether the sidebar and Claude's panel are open. */
async function shows(page: Page, { stage, chapterId, title, sidebar, claude }: { stage: "review" | "translate"; chapterId: number; title: string; sidebar: boolean; claude: boolean }) {
  await expect(page.locator(`[data-stage=${stage}] button`)).toHaveAttribute("aria-current", "true")
  await expect(page.locator(`[data-chapter-id="${chapterId}"] button`)).toHaveAttribute("aria-current", "true")
  await expect(page.locator("header [data-slot=breadcrumb-page]")).toHaveText(title)
  await expect(page.locator("[data-slot=sidebar][data-state]")).toHaveAttribute("data-state", sidebar ? "expanded" : "collapsed")
  await expect(page.locator("[data-claude]")).toHaveCount(claude ? 1 : 0)
  await expect(page.locator("[data-scan]")).toHaveCount(stage === "review" ? 1 : 0)
}

test("the stage, the chapter, the sidebar and Claude's panel are as they were left, after a reload and in another window", async ({ page, browser, door, sql }) => {
  ofTheRealBook()
  const [, , third] = sql.prepare("SELECT id, title FROM chapter ORDER BY idx").all().map((r) => ({ id: Number(r.id), title: String(r.title) }))
  await page.goto(door)
  // as on a first launch
  await shows(page, { stage: "translate", chapterId: Number(sql.prepare("SELECT id FROM chapter ORDER BY idx").get()!.id), title: String(sql.prepare("SELECT title FROM chapter ORDER BY idx").get()!.title), sidebar: true, claude: false })

  await page.locator(`[data-chapter-id="${third!.id}"] button`).click()
  await page.locator("[data-stage=review] button").click()
  await page.locator("[data-slot=sidebar-trigger]").click()
  await page.getByRole("button", { name: "Claude", exact: true }).click()
  const left = { stage: "review", chapterId: third!.id, title: third!.title, sidebar: false, claude: true } as const
  await shows(page, left)

  await page.reload()
  await shows(page, left)

  const other = await browser.newContext()
  try {
    const another = await other.newPage()
    await another.goto(door)
    await shows(another, left)
  } finally {
    await other.close()
  }
})

test("the glossary and the conversation, in the middle, are there again after a reload", async ({ page, door }) => {
  await page.goto(door)
  await page.getByRole("button", { name: /^Glossary/ }).click()
  await expect(page.locator("header [data-slot=breadcrumb-page]")).toHaveText("Glossary")
  await page.reload()
  await expect(page.locator("header [data-slot=breadcrumb-page]")).toHaveText("Glossary")
  await expect(page.getByRole("button", { name: /^Glossary/ })).toHaveAttribute("aria-current", "true")

  const chat = page.locator("[data-sidebar=sidebar]").getByRole("button", { name: "Chat", exact: true })
  await chat.click()
  await expect(chat).toHaveAttribute("aria-current", "true")
  await page.reload()
  await expect(chat).toHaveAttribute("aria-current", "true")
  // in the book's place, not beside it
  await expect(page.locator("[data-claude]")).toHaveCount(1)
  await expect(page.locator("aside [data-claude]")).toHaveCount(0)
})

/** The chapter with the most paragraphs, and its paragraphs in order. */
function longest(sql: import("node:sqlite").DatabaseSync) {
  const { chapterId } = sql.prepare("SELECT chapter_id chapterId FROM segment GROUP BY chapter_id ORDER BY count(*) DESC LIMIT 1").get() as { chapterId: number }
  const ids = sql.prepare("SELECT id FROM segment WHERE chapter_id = ? ORDER BY idx").all(chapterId).map((r) => Number(r.id))
  return { chapterId: Number(chapterId), ids }
}
/** How far the paragraph's top is below the top of what the chapter scrolls in. */
const fromTop = async (page: Page, segmentId: number) => {
  const [row, body] = await Promise.all([page.locator(`[data-body] [data-segment-id="${segmentId}"]`).boundingBox(), page.locator("[data-body]").boundingBox()])
  return Math.round(row!.y - body!.y) || 0
}
const toTop = (page: Page, segmentId: number) => page.locator(`[data-body] [data-segment-id="${segmentId}"]`).evaluate((row) => row.scrollIntoView({ block: "start" }))

test("the chapter opens scrolled to the paragraph that was at the top, kept once the scroll is still, or as the page goes", async ({ page, door, sql, api }) => {
  const { chapterId, ids } = longest(sql)
  const [first, second] = [ids[Math.floor(ids.length / 3)]!, ids[Math.floor(ids.length / 2)]!]
  await page.goto(door)
  await page.locator(`[data-chapter-id="${chapterId}"] button`).click()
  await expect(page.locator("[data-body] [data-segment-id]")).toHaveCount(ids.length)

  await toTop(page, first)
  await expect.poll(async () => (await api("getSettings", {})).body.view?.segmentId).toBe(first)
  await page.reload()
  await expect.poll(() => fromTop(page, first)).toBe(0)

  // reloaded at once: the scroll is not still yet, and is kept as the page goes
  await toTop(page, second)
  await page.reload()
  await expect.poll(() => fromTop(page, second)).toBe(0)
})

test("review opens on the paragraph chosen, the scan on its page and as wide as it was left; translation opens there too", async ({ page, door, sql }) => {
  ofTheRealBook()
  const { chapterId, ids } = longest(sql)
  const chosen = ids[Math.floor(ids.length / 2)]!
  const pageStart = Number(sql.prepare("SELECT page_start p FROM segment WHERE id = ?").get(chosen)!.p)
  await page.goto(door)
  await page.locator("[data-stage=review] button").click()
  await page.locator(`[data-chapter-id="${chapterId}"] button`).click()
  await page.locator(`[data-review-list] [data-segment-id="${chosen}"]`).click()
  const selected = page.locator("[data-review-list] [data-selected=true]")
  await expect(selected).toHaveAttribute("data-segment-id", String(chosen))

  await page.reload()
  await expect(selected).toHaveAttribute("data-segment-id", String(chosen))
  await expect(page.locator("[data-scan] [data-page-no]")).toHaveAttribute("data-page-no", String(pageStart))
  await expect(selected).toBeInViewport()

  // the scan folded away stays so
  await page.locator("header").click()
  await page.keyboard.press("ControlOrMeta+i")
  await expect(page.locator("[data-scan]")).toBeHidden()
  await page.reload()
  await expect(selected).toHaveAttribute("data-segment-id", String(chosen))
  await expect(page.locator("[data-scan]")).toBeHidden()

  // the same chapter in translation opens at the paragraph that was chosen
  await page.locator("[data-stage=translate] button").click()
  // review shows until the chapter in translation is there
  await expect(page.locator("[data-stage=translate] button")).toHaveAttribute("aria-current", "true")
  await expect.poll(() => fromTop(page, chosen)).toBe(0)
})
