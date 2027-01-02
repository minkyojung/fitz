// A translation whose source changed when the book moved to another edition: it is marked, the change is shown word by
// word, and the mark goes once the translator has looked. The book here has not moved: the test writes the one row a
// move would have left.
import { DatabaseSync } from "node:sqlite"

import { expect, test, ofTheRealBook } from "./server.ts"

test("a translation whose source changed is marked, in its chapter's count too; looked at, the mark is gone for good", async ({ page, door, sql }) => {
  ofTheRealBook()
  const s = sql.prepare("SELECT id, chapter_id, source_text FROM segment WHERE target_doc IS NOT NULL AND source_text LIKE '% the %' ORDER BY chapter_id, idx LIMIT 1").get()!
  const [id, chapterId, now] = [Number(s.id), Number(s.chapter_id), String(s.source_text)]
  const was = now.replace(" the ", " that ")
  const seed = new DatabaseSync(sql.location()!)
  seed.exec("PRAGMA busy_timeout = 5000")
  seed.prepare("INSERT INTO source_before(segment_id, source_text, flagged) VALUES (?, ?, 1)").run(id, was)
  seed.close()

  await page.goto(door)
  const chapter = page.locator(`[data-chapter-id="${chapterId}"]`)
  await expect(chapter.locator("[data-source-changed-count]")).toHaveText("1")
  await chapter.locator("button").click()
  const row = page.locator(`[data-segment-id="${id}"]`)
  const mark = row.locator("[data-source-changed]")
  await expect(mark).toBeVisible()
  await expect(page.locator("[data-source-changed]")).toHaveCount(1)

  // opening it is not a click on the paragraph: no editor opens
  await mark.click()
  await expect(page.locator("[contenteditable=true]")).toHaveCount(0)
  const diff = page.locator("[data-diff]")
  await expect(diff.locator("del")).toHaveText("that")
  await expect(diff.locator("ins")).toHaveText("the")
  expect((await diff.innerText()).replace("that", "").replace(/\s+/g, " ")).toBe(now.replace(/\s+/g, " "))

  await page.getByRole("button", { name: "Seen" }).click()
  await expect(mark).toHaveCount(0)
  await expect(chapter.locator("[data-source-changed-count]")).toHaveCount(0)
  expect(sql.prepare("SELECT seen_at IS NOT NULL AS seen, source_text FROM source_before WHERE segment_id = ?").get(id)).toEqual({ seen: 1, source_text: was })

  await page.reload()
  await chapter.locator("button").click()
  await expect(row).toBeVisible()
  await expect(page.locator("[data-source-changed]")).toHaveCount(0)
  await expect(page.locator("[data-source-changed-count]")).toHaveCount(0)
})
