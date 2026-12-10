// What the page asks for again when the book changes: one save, and the requests that follow it (docs/structure-review.md §2).
import type { DatabaseSync } from "node:sqlite"

import { expect, test } from "./server.ts"

const untranslated = (sql: DatabaseSync) => {
  const s = sql.prepare("SELECT id, chapter_id FROM segment WHERE target_doc IS NULL AND id NOT IN (SELECT segment_id FROM draft) ORDER BY chapter_id DESC, idx DESC LIMIT 1").get()!
  return { id: Number(s.id), chapterId: Number(s.chapter_id) }
}
/** The writes the save makes — its own, and keeping where the translator now is (Tab goes on to the next paragraph: the
 *  window's place is kept, as it is whenever it changes, sooner or later after the save); everything else asked for is
 *  the page reading the book again. */
const WRITES = new Set(["saveDraft", "dropDraft", "updateSegment", "saveSettings"])

test("one save asks for the book again once", async ({ page, door, sql }) => {
  const { id, chapterId } = untranslated(sql)
  await page.goto(door)
  await page.locator(`[data-chapter-id="${chapterId}"] button`).click()
  const target = page.locator(`[data-segment-id="${id}"] [data-side=target]`)
  await expect(target).toHaveText("Not translated")
  const badge = page.locator(`[data-chapter-id="${chapterId}"] [data-slot=sidebar-menu-badge]`)
  const [done, total] = (await badge.textContent())!.split("/").map(Number)

  await target.click()
  await expect(page.locator(`[data-segment-id="${id}"] [contenteditable=true]`)).toBeFocused()
  await page.keyboard.insertText("한 번만 다시 묻는 번역")
  const asked: Record<string, number> = {}
  page.on("request", (r) => {
    const name = new URL(r.url()).pathname.match(/^\/api\/(\w+)$/)?.[1]
    if (name && !WRITES.has(name)) asked[name] = (asked[name] ?? 0) + 1
  })
  await page.keyboard.press("Tab")

  // the sidebar's count comes from a read made after the save: by then every read the save set off has been asked for
  await expect(badge).toHaveText(`${done! + 1}/${total}`)
  await expect(target).toHaveText("한 번만 다시 묻는 번역")
  // the save's own word of it and the server's are one change; what no change touches is not asked for again
  expect(asked).toEqual({ listChapters: 1, listGlossary: 1, listSegments: 1, listNotes: 1, listMemos: 1 })
})

test("a connection that drops asks for everything again", async ({ page, door }) => {
  const connections: { close: () => Promise<void> }[] = []
  await page.routeWebSocket(/\/live$/, (ws) => {
    ws.connectToServer()
    connections.push({ close: () => ws.close() })
  })
  await page.goto(door)
  await expect(page.locator("[data-chapter-id]").first()).toBeVisible()
  await expect.poll(() => connections.length).toBe(1)
  const asked: Record<string, number> = {}
  page.on("request", (r) => {
    const name = new URL(r.url()).pathname.match(/^\/api\/(\w+)$/)?.[1]
    if (name) asked[name] = (asked[name] ?? 0) + 1
  })

  // something may have been missed while the page was deaf: the server may even be another one
  await connections[0]!.close()
  await expect.poll(() => connections.length, { timeout: 10_000 }).toBeGreaterThan(1)
  await expect.poll(() => asked).toMatchObject({ hello: 1, getBook: 1, listPages: 1, getSettings: 1, listChapters: 1, listGlossary: 1 })
})
