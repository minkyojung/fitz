// The live channel in the browser: what another window, or another writer, does to the book shows without a reload.
import type { DatabaseSync } from "node:sqlite"

import { expect, test } from "./server.ts"

const untranslated = (sql: DatabaseSync) => {
  const s = sql.prepare("SELECT id, chapter_id, version FROM segment WHERE target_doc IS NULL AND id NOT IN (SELECT segment_id FROM draft) ORDER BY chapter_id DESC, idx DESC LIMIT 1").get()!
  return { id: Number(s.id), chapterId: Number(s.chapter_id), version: Number(s.version) }
}
const translation = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })

test("what one window saves shows in another, and in the sidebar's counts, without a reload", async ({ page, door, sql, context }) => {
  const { id, chapterId } = untranslated(sql)
  const other = await context.newPage()
  for (const p of [page, other]) {
    await p.goto(door)
    await p.locator(`[data-chapter-id="${chapterId}"] button`).click()
    await expect(p.locator(`[data-segment-id="${id}"] [data-side=target]`)).toHaveText("Not translated")
  }
  const badge = other.locator(`[data-chapter-id="${chapterId}"] [data-slot=sidebar-menu-badge]`)
  const [done, total] = (await badge.textContent())!.split("/").map(Number)

  await page.locator(`[data-segment-id="${id}"] [data-side=target]`).click()
  await expect(page.locator(`[data-segment-id="${id}"] [contenteditable=true]`)).toBeFocused()
  await page.keyboard.insertText("다른 창에서도 보이는 번역")
  await page.keyboard.press("Tab")
  await page.keyboard.press("Escape")

  await expect(other.locator(`[data-segment-id="${id}"] [data-side=target]`)).toHaveText("다른 창에서도 보이는 번역")
  await expect(badge).toHaveText(`${done! + 1}/${total}`)
  // ⌘Z in the first window is seen in the second too
  await page.locator("header").click()
  await page.keyboard.press("ControlOrMeta+z")
  await expect(other.locator(`[data-segment-id="${id}"] [data-side=target]`)).toHaveText("Not translated")
  await other.close()
})

test("a change made by another writer shows on the page", async ({ page, door, sql, api }) => {
  const { id, chapterId, version } = untranslated(sql)
  await page.goto(door)
  await page.locator(`[data-chapter-id="${chapterId}"] button`).click()
  const target = page.locator(`[data-segment-id="${id}"] [data-side=target]`)
  await expect(target).toHaveText("Not translated")
  expect((await api("updateSegment", { id, patch: { targetDoc: translation("밖에서 쓴 번역") }, expectVersion: version })).status).toBe(200)
  await expect(target).toHaveText("밖에서 쓴 번역")
  expect((await api("undo", {})).status).toBe(200)
  await expect(target).toHaveText("Not translated")
})

test("a connection that drops is made again, and what changed meanwhile shows", async ({ page, door, sql, api }) => {
  const { id, chapterId, version } = untranslated(sql)
  const connections: { close: () => Promise<void> }[] = []
  await page.routeWebSocket(/\/live$/, (ws) => {
    ws.connectToServer()
    connections.push({ close: () => ws.close() })
  })
  await page.goto(door)
  await page.locator(`[data-chapter-id="${chapterId}"] button`).click()
  const target = page.locator(`[data-segment-id="${id}"] [data-side=target]`)
  await expect(target).toHaveText("Not translated")
  await expect.poll(() => connections.length).toBe(1)

  // the connection goes, and a change is made while the page is deaf
  await connections[0]!.close()
  expect((await api("updateSegment", { id, patch: { targetDoc: translation("끊긴 사이에 쓴 번역") }, expectVersion: version })).status).toBe(200)
  // the page connects again by itself, and asks again for what it shows
  await expect.poll(() => connections.length, { timeout: 10_000 }).toBeGreaterThan(1)
  await expect(target).toHaveText("끊긴 사이에 쓴 번역")
  expect((await api("undo", {})).status).toBe(200)
  await expect(target).toHaveText("Not translated")
})
