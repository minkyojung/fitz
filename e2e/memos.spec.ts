// Translation memos (docs/understanding.md §2.2): put on words chosen in a paragraph's source or translation, in the bar
// over them; the words shaded, and what the memo says told when they are pointed at; pressed, they open the memo in a
// popover, where what it is about, whether it is done, whom it is for and what it says are changed, and it is taken
// away. A recording answers in place of Claude Code: its panel is open in one test, for the keys the memo's form takes
// from it.
import type { DatabaseSync } from "node:sqlite"

import type { Locator, Page } from "@playwright/test"

import { findTerms, type GlossaryEntry } from "../shared/glossary-rule.ts"
import { expect, test, ofTheRealBook } from "./server.ts"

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

test("words chosen in a source or a translation take a memo, written in the bar: shaded there, opened from them; its keys are its own, not the model's", async ({ page, door, sql }) => {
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
  // not listed under the paragraph: its words open it
  await expect(row.locator("[data-memos]")).toHaveCount(0)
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
  const placed = row.locator("[data-side=target] [data-memo-words]")
  await expect(placed).toHaveText(korean)
  // pressed, its words open it — not the translation's editor
  await placed.click()
  const popover = page.locator("[data-memo-popover]")
  await expect(popover.locator("[data-memo-place]")).toHaveText(`Translation “${korean}”`)
  await expect(popover.getByRole("textbox", { name: "Memo" })).toHaveValue("직역에 가깝게 둠")
  await expect(row.locator("[contenteditable=true]")).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(popover).toHaveCount(0)
  // the text is the text: nothing added to either side
  const text = sql.prepare("SELECT source_text, target_text FROM segment WHERE id = ?").get(segmentId)!
  expect(await row.locator("[data-side=source] p").first().textContent()).toBe(text.source_text)
  expect(await row.locator("[data-side=target] p").first().textContent()).toBe(text.target_text)

  // ⌘Z takes the last away
  await page.locator("header").click()
  await page.keyboard.press("ControlOrMeta+z")
  await expect(placed).toHaveCount(0)
  await expect(row.locator("[data-side=source] [data-memo-words]")).toHaveText(word)
  expect(memosOf(sql, segmentId)).toHaveLength(1)
})

test("a memo is told where its words are pointed at, and opened where they are pressed: changed there, saved as the popover closes but not on Escape; taken away, and ⌘Z brings it back", async ({ page, door, sql, api, complaints }) => {
  ofTheRealBook()
  const s = paragraph(sql)
  const segmentId = Number(s.id)
  const version = Number(sql.prepare("SELECT version FROM segment WHERE id = ?").get(segmentId)!.version)
  await api("addMemo", { segmentId, side: "source", at: { start: 0, end: 5, expectVersion: version }, body: "처음 말", kind: "meaning", external: true })
  const one = () => memosOf(sql, segmentId)[0]
  await page.goto(door)
  await page.locator(`[data-chapter-id="${s.chapter_id}"] button`).click()
  const words = page.locator(`[data-segment-id="${segmentId}"] [data-side=source] [data-memo-words]`).first()
  await words.hover()
  await expect(page.locator("[data-memos-said]")).toHaveText("처음 말")
  await words.click()
  const popover = page.locator("[data-memo-popover]")
  const memo = popover.locator("[data-memo-id]")
  await expect(memo).toHaveCount(1)
  await expect(page.locator(`[data-segment-id="${segmentId}"] [data-memos]`)).toHaveCount(0)

  await memo.getByRole("checkbox", { name: "Done" }).click()
  await expect.poll(() => one()?.done).toBe(1)
  await memo.getByRole("combobox", { name: "Kind" }).click()
  await page.getByRole("option", { name: "Wording" }).click()
  await expect.poll(() => one()?.kind).toBe("wording")
  await memo.getByRole("combobox", { name: "For" }).click()
  await page.getByRole("option", { name: "Internal" }).click()
  await expect.poll(() => one()?.external).toBe(0)
  // its lists chosen in, the popover is open still
  await expect(popover).toBeVisible()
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

  // written, and the popover closed by a press elsewhere: saved, as leaving the field does
  await box.fill("닫으며 저장")
  await page.locator("header").click()
  await expect(popover).toHaveCount(0)
  await expect.poll(() => one()?.body).toBe("닫으며 저장")
  // written, and let go with Escape: not saved
  await words.click()
  await box.fill("버릴 말")
  await page.keyboard.press("Escape")
  await expect(popover).toHaveCount(0)
  await words.click()
  await expect(box).toHaveValue("닫으며 저장")
  expect(one()?.body).toBe("닫으며 저장")
  // changed elsewhere while it is written: the popover is held open, with why and what was written; closed again, what
  // was written is saved on top
  await box.fill("내 말")
  await api("setMemo", { id: Number(one()!.id), body: "다른 곳에서", was: "닫으며 저장" })
  await page.locator("header").click()
  await expect(memo.locator("[data-memo-problem]")).toContainText("it is now “다른 곳에서”")
  await expect(box).toHaveValue("내 말")
  // the refused save is the point here: the browser logs it, and nothing else
  expect(complaints.length).toBeGreaterThan(0)
  expect(complaints.every((c) => c.includes("409"))).toBe(true)
  complaints.length = 0
  await page.locator("header").click()
  await expect(popover).toHaveCount(0)
  await expect.poll(() => one()?.body).toBe("내 말")

  // taken away: nothing is left to show
  await words.click()
  await memo.getByRole("button", { name: "Delete memo" }).click()
  await expect(popover).toHaveCount(0)
  await expect(words).toHaveCount(0)
  expect(memosOf(sql, segmentId)).toEqual([])
  await page.locator("header").click()
  await page.keyboard.press("ControlOrMeta+z")
  await words.click()
  await expect(box).toHaveValue("내 말")
  expect(one()).toMatchObject({ body: "내 말", kind: "wording", external: 0, done: 1 })
})

test("a memo on a term's words is told with the term where they are pointed at, and opened, not the term, where they are pressed", async ({ page, door, sql, api }) => {
  const glossary = sql.prepare("SELECT term, translation, aliases FROM glossary").all().map((r) => ({ ...r }) as unknown as GlossaryEntry)
  const rows = sql.prepare("SELECT s.id, s.chapter_id, s.source_text, s.version FROM segment s WHERE s.target_text IS NOT NULL AND s.kind = 'paragraph' AND NOT EXISTS (SELECT 1 FROM comment c WHERE c.segment_id = s.id) ORDER BY s.chapter_id, s.idx").all()
  // a term alone in its mark: no other term over its words
  const found = rows.flatMap((r) => {
    const places = findTerms(String(r.source_text), glossary)
    const place = places.find((p) => !places.some((q) => q !== p && q.start < p.end && p.start < q.end))
    return place ? [{ id: Number(r.id), chapterId: Number(r.chapter_id), version: Number(r.version), place, said: String(r.source_text).slice(place.start, place.end) }] : []
  })[0]
  expect(found, "a paragraph with a term").toBeDefined()
  const { id, chapterId, version, place, said } = found!
  await api("addMemo", { segmentId: id, side: "source", at: { start: place.start, end: place.end, expectVersion: version }, body: "용어에 단 메모", kind: "meaning", external: false })
  await page.goto(door)
  await page.locator(`[data-chapter-id="${chapterId}"] button`).click()
  const words = page.locator(`[data-segment-id="${id}"] [data-side=source] [data-memo-words]`)
  await expect(words).toHaveText(said)
  await expect(page.locator(`[data-segment-id="${id}"] mark:has([data-memo-words])`)).toHaveAttribute("data-term", place.entry.term)
  // one tooltip, the term's, saying what the memo says too
  await words.hover()
  const tip = page.locator("[data-slot=tooltip-content]")
  await expect(tip.locator("[data-memos-said]")).toHaveText("용어에 단 메모")
  await expect(tip).toContainText(place.entry.translation || "Not decided yet")
  await expect(tip).toHaveCount(1)
  await words.click()
  await expect(page.locator("[data-memo-popover] [data-memo-id]")).toHaveCount(1)
  await expect(page.locator("[data-term-form]")).toHaveCount(0)
})
