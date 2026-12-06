// Where the translator was and how the window was laid out are the server's (docs/view-state.md): a reload, or a window
// that never saw this one — another launch, as far as a browser knows — opens as the window was left.
import type { Page } from "@playwright/test"

import { expect, test } from "./server.ts"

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
