// Translation memos (docs/understanding.md §2.2): put on words chosen in a paragraph's source or translation, in the bar
// over them; the words shaded; the memo listed under the paragraph, where what it is about, whether it is done, whom it
// is for and what it says are changed, and it is taken away. A recording answers in place of Claude Code: its panel is
// open in one test, for the keys the memo's form takes from it.
import type { DatabaseSync } from "node:sqlite"

import type { Locator, Page } from "@playwright/test"

import { expect, test } from "./server.ts"

test.use({ recording: "talk" })

const memosOf = (sql: DatabaseSync, segmentId: number) =>
  sql.prepare("SELECT id, side, src_exact exact, body, kind, external, resolved done FROM comment WHERE segment_id = ? ORDER BY id").all(segmentId).map((r) => ({ ...r }))
/** A translated paragraph of one block with no memos, long enough to have words said once on either side. */
const paragraph = (sql: DatabaseSync) =>
  sql.prepare("SELECT s.id, s.chapter_id FROM segment s WHERE s.target_text IS NOT NULL AND s.target_text NOT LIKE '%' || char(10) || '%' AND length(s.target_text) > 80 AND s.kind = 'paragraph' AND NOT EXISTS (SELECT 1 FROM comment c WHERE c.segment_id = s.id) ORDER BY s.id LIMIT 1").get()!

/** Drag over a word said once in `side`: a word of the kind `of` matches. */
async function choose(page: Page, side: Locator, of: "latin" | "hangul") {
  await side.scrollIntoViewIfNeeded()
  const at = await side.evaluate((root, of) => {
    const p = root.querySelector("p")!
    const whole = p.textContent ?? ""
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      for (const m of node.data.matchAll(of === "latin" ? /[A-Za-z]{6,}/g : /[가-힣]{3,}/g)) {
        if (whole.split(m[0]).length !== 2) continue
        const range = document.createRange()
        range.setStart(node, m.index)
        range.setEnd(node, m.index + m[0].length)
        const r = range.getBoundingClientRect()
        return { word: m[0], left: r.left, right: r.right, y: r.top + r.height / 2 }
      }
    }
    return null
  }, of)
  expect(at, "a word said once").not.toBeNull()
  await page.mouse.move(at!.left + 1, at!.y)
  await page.mouse.down()
  await page.mouse.move(at!.right - 1, at!.y, { steps: 6 })
  await page.mouse.up()
  return at!.word
}

test("words chosen in a source or a translation take a memo, written in the bar: shaded there, listed under the paragraph; its keys are its own, not the model's", async ({ page, door, sql }) => {
  const s = paragraph(sql)
  const segmentId = Number(s.id)
  await page.goto(door)
  await page.locator(`[data-chapter-id="${s.chapter_id}"] button`).click()
  const row = page.locator(`[data-segment-id="${segmentId}"]`)
  // Claude's panel open beside the book: its model keys are heard from anywhere
  await page.getByRole("button", { name: "Claude" }).click()
  const model = page.locator("[data-claude]").getByRole("button", { name: /^Model and effort/ })
  await expect(model).toHaveAccessibleName("Model and effort: Opus 5.5, Medium")

  // in the source: with the glossary's offer, until the memo is written
  const word = await choose(page, row.locator("[data-side=source]"), "latin")
  const bar = page.locator("[data-selection-bar]")
  await expect(bar.getByRole("button")).toHaveText(["Add to glossary", "Memo"])
  await bar.getByRole("button", { name: "Memo" }).click()
  const box = bar.getByRole("textbox", { name: "New memo" })
  await expect(box).toBeFocused()
  await expect(bar.getByRole("button", { name: "Add to glossary" })).toHaveCount(0)
  await page.keyboard.insertText("무슨 뜻일까")
  // what it is about and whom it is for, in one button, as the model and its effort are
  const choice = bar.getByRole("button", { name: /^Kind and audience/ })
  await expect(choice).toHaveAccessibleName("Kind and audience: Meaning, External")
  // ⌃⌘2: its second kind; ⇧⌘/: kept in the app — and the model and its effort as they were
  await page.keyboard.press("Control+Meta+Digit2")
  await expect(choice).toHaveAccessibleName("Kind and audience: Fact, External")
  await page.keyboard.press("Shift+Meta+Slash")
  await expect(choice).toHaveAccessibleName("Kind and audience: Fact, Internal")
  await expect(model).toHaveAccessibleName("Model and effort: Opus 5.5, Medium")
  await page.keyboard.press("ControlOrMeta+Enter")
  await expect(bar).toHaveCount(0)
  expect(memosOf(sql, segmentId)).toEqual([{ id: expect.any(Number), side: "source", exact: word, body: "무슨 뜻일까", kind: "fact", external: 0, done: 0 }])
  await expect(row.locator("[data-side=source] [data-memo-words]")).toHaveText(word)
  const listed = row.locator("[data-memos] [data-memo-id]")
  await expect(listed).toHaveCount(1)
  await expect(listed.locator("[data-memo-place]")).toHaveText(`Source “${word}”`)
  await expect(listed.getByRole("textbox", { name: "Memo" })).toHaveValue("무슨 뜻일까")
  // outside the form the keys are the model's again
  await page.locator("header").click()
  await page.keyboard.press("Shift+Meta+Slash")
  await expect(model).toHaveAccessibleName("Model and effort: Opus 5.5, High")

  // in the translation: with the notes' offer
  const korean = await choose(page, row.locator("[data-side=target]"), "hangul")
  await expect(bar.getByRole("button", { name: "Translator's note" })).toBeVisible()
  await bar.getByRole("button", { name: "Memo" }).click()
  await page.keyboard.insertText("직역에 가깝게 둠")
  // chosen in the button's list: a kind keeps it open, for the audience, which closes it — the bar and what is written
  // there all the while
  const choice2 = bar.getByRole("button", { name: /^Kind and audience/ })
  await choice2.click()
  const list = page.locator("[data-slot=popover-content]")
  await expect(list.getByRole("group", { name: "Kind" }).getByRole("button")).toHaveText(["Meaning⌃⌘1", "Fact⌃⌘2", "Wording⌃⌘3"])
  await list.getByRole("button", { name: "Wording" }).click()
  await expect(list).toBeVisible()
  await list.getByRole("button", { name: "Internal" }).click()
  await expect(list).toHaveCount(0)
  await expect(choice2).toHaveAccessibleName("Kind and audience: Wording, Internal")
  await expect(bar.getByRole("textbox", { name: "New memo" })).toHaveValue("직역에 가깝게 둠")
  await bar.getByRole("button", { name: "Add memo" }).click()
  await expect(bar).toHaveCount(0)
  expect(memosOf(sql, segmentId).at(-1)).toEqual({ id: expect.any(Number), side: "target", exact: korean, body: "직역에 가깝게 둠", kind: "wording", external: 0, done: 0 })
  await expect(row.locator("[data-side=target] [data-memo-words]")).toHaveText(korean)
  await expect(listed).toHaveCount(2)
  // the text is the text: nothing added to either side
  const text = sql.prepare("SELECT source_text, target_text FROM segment WHERE id = ?").get(segmentId)!
  expect(await row.locator("[data-side=source] p").first().textContent()).toBe(text.source_text)
  expect(await row.locator("[data-side=target] p").first().textContent()).toBe(text.target_text)

  // ⌘Z takes the last away
  await page.locator("header").click()
  await page.keyboard.press("ControlOrMeta+z")
  await expect(listed).toHaveCount(1)
  expect(memosOf(sql, segmentId)).toHaveLength(1)
})

test("a memo is changed where it is listed — its kind, whether it is done, whom it is for, its words — and taken away; ⌘Z brings it back", async ({ page, door, sql, api }) => {
  const s = paragraph(sql)
  const segmentId = Number(s.id)
  const version = Number(sql.prepare("SELECT version FROM segment WHERE id = ?").get(segmentId)!.version)
  await api("addMemo", { segmentId, side: "source", at: { start: 0, end: 5, expectVersion: version }, body: "처음 말", kind: "meaning", external: true })
  const one = () => memosOf(sql, segmentId)[0]
  await page.goto(door)
  await page.locator(`[data-chapter-id="${s.chapter_id}"] button`).click()
  const memo = page.locator(`[data-segment-id="${segmentId}"] [data-memos] [data-memo-id]`)
  await expect(memo).toHaveCount(1)

  await memo.getByRole("checkbox", { name: "Done" }).click()
  await expect.poll(() => one()?.done).toBe(1)
  await memo.getByRole("combobox", { name: "Kind" }).click()
  await page.getByRole("option", { name: "Wording" }).click()
  await expect.poll(() => one()?.kind).toBe("wording")
  await memo.getByRole("combobox", { name: "For" }).click()
  await page.getByRole("option", { name: "Internal" }).click()
  await expect.poll(() => one()?.external).toBe(0)
  const box = memo.getByRole("textbox", { name: "Memo" })
  await box.fill("고친 말")
  // saved, and the page told so: what it knows the memo to say is this now
  const saved = page.waitForResponse((r) => r.url().endsWith("/api/setMemo"))
  await page.keyboard.press("ControlOrMeta+Enter")
  await saved
  await expect.poll(() => one()?.body).toBe("고친 말")
  // emptied, it is as it was, and says why
  await box.fill(" ")
  await page.keyboard.press("ControlOrMeta+Enter")
  await expect(memo.locator("[data-memo-problem]")).toContainText("can't be empty")
  await expect(box).toHaveValue("고친 말")

  await memo.getByRole("button", { name: "Delete memo" }).click()
  await expect(memo).toHaveCount(0)
  expect(memosOf(sql, segmentId)).toEqual([])
  await page.locator("header").click()
  await page.keyboard.press("ControlOrMeta+z")
  await expect(memo).toHaveCount(1)
  expect(one()).toMatchObject({ body: "고친 말", kind: "wording", external: 0, done: 1 })
})
