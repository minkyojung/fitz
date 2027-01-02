// The glossary's terms in the source of a chapter: marked where they are, red where the translation has none of the
// agreed forms — as the checks on Claude's translations judge it. On a copy of the real book.
import type { DatabaseSync } from "node:sqlite"

import type { Page } from "@playwright/test"

import { checkTranslations } from "../server/agent/checks.ts"
import { openBook } from "../server/book.ts"
import { findTerms, missingForms, type GlossaryEntry } from "../shared/glossary-rule.ts"
import { expect, test, ofTheRealBook } from "./server.ts"

interface Seg { id: number; chapterId: number; source: string; target: string | null; version: number }
const glossaryOf = (sql: DatabaseSync): GlossaryEntry[] => sql.prepare("SELECT term, translation, aliases FROM glossary").all().map((r) => ({ ...r }) as unknown as GlossaryEntry)
const segmentsOf = (sql: DatabaseSync, chapterId: number): Seg[] =>
  sql.prepare("SELECT id, chapter_id chapterId, source_text source, target_text target, version FROM segment WHERE chapter_id = ? ORDER BY idx").all(chapterId).map((r) => ({ ...r }) as unknown as Seg)
const chapterIds = (sql: DatabaseSync) => sql.prepare("SELECT id FROM chapter ORDER BY idx").all().map((r) => Number(r.id))
/** How many marks a text has: places that overlap are one. */
const marksIn = (text: string, glossary: GlossaryEntry[]) => {
  let end = -1
  let n = 0
  for (const p of findTerms(text, glossary)) {
    if (p.start >= end) n++
    end = Math.max(end, p.end)
  }
  return n
}
/** A translated paragraph, with a term whose agreed form its translation has, the form being in it once — a term alone
 *  in its mark, so that what the mark says is missing is that term and no other. (Terms that overlap are one mark, which
 *  names them all: "terms that overlap…" below. The development copy has such a pair, Sam the Banana Man and Banana
 *  Man, in a paragraph translated on 2026-12-04 that comes before any other this finds.) */
function agreeing(sql: DatabaseSync) {
  const glossary = glossaryOf(sql)
  for (const id of chapterIds(sql))
    for (const s of segmentsOf(sql, id)) {
      if (!s.target || s.target.includes("\n")) continue
      const places = findTerms(s.source, glossary)
      const alone = places.filter((p) => !places.some((q) => q !== p && q.start < p.end && p.start < q.end))
      const entry = alone.map((p) => p.entry).find((e) => e.translation && !e.aliases && s.target!.split(e.translation).length === 2)
      if (entry && !missingForms(places.map((p) => p.entry), s.target).length) return { segment: s, entry }
    }
  throw new Error("the copy has no such paragraph")
}

const source = (page: Page, id: number) => page.locator(`[data-segment-id="${id}"] [data-side=source]`)
const target = (page: Page, id: number) => page.locator(`[data-segment-id="${id}"] [data-side=target]`)
async function openChapter(page: Page, door: string, chapterId: number) {
  await page.goto(door)
  await page.locator(`[data-chapter-id="${chapterId}"] button`).click()
  await expect(page.locator("[data-segment-id]").first()).toBeVisible()
}

test("every term of a chapter's source is marked, and the text on the screen is the text in the book", async ({ page, door, sql }) => {
  ofTheRealBook()
  const glossary = glossaryOf(sql)
  const busiest = chapterIds(sql).map((id) => ({ id, marks: segmentsOf(sql, id).reduce((n, s) => n + marksIn(s.source, glossary), 0) })).sort((a, b) => b.marks - a.marks)[0]!
  expect(busiest.marks).toBeGreaterThan(50)
  await openChapter(page, door, busiest.id)
  await expect(page.locator("[data-side=source] [data-term]")).toHaveCount(busiest.marks)
  const rows = segmentsOf(sql, busiest.id)
  const shown = await page.locator("[data-segment-id]").evaluateAll((els) => els.map((el) => [...el.querySelectorAll("[data-side=source] p")].map((p) => p.textContent).join("\n")))
  expect(shown).toEqual(rows.map((s) => s.source))
  // no term is marked in a translation, and none in Review, where a click on the source edits it
  await expect(page.locator("[data-side=target] [data-term]")).toHaveCount(0)
  await page.locator("[data-stage=review] button").click()
  await expect(page.locator("[data-side=source]").first()).toBeVisible()
  await expect(page.locator("[data-side=source] [data-term]")).toHaveCount(0)
})

test("what is marked as missing is what the checks on Claude's translations would say, paragraph by paragraph", async ({ page, door, sql }) => {
  ofTheRealBook()
  const file = String(sql.prepare("SELECT file FROM pragma_database_list WHERE name = 'main'").get()?.file)
  const book = openBook(file)
  try {
    let wrong = 0
    for (const id of chapterIds(sql)) {
      const translated = segmentsOf(sql, id).filter((s) => s.target?.trim())
      if (!translated.length) continue
      const said = checkTranslations(book, new Map(translated.map((s) => [s.id, ""]))).flatMap((f) => (f.kind === "term" ? [`${f.segmentId} ${f.term}`] : []))
      wrong += said.length
      await openChapter(page, door, id)
      await expect(page.locator(`[data-segment-id="${translated.at(-1)!.id}"]`)).toBeAttached()
      const shown = await page.locator("[data-side=source] [data-missing]").evaluateAll((els) =>
        els.flatMap((el) => el.getAttribute("data-missing")!.split("|").map((term) => `${el.closest("[data-segment-id]")!.getAttribute("data-segment-id")} ${term}`)))
      expect([...new Set(shown)].sort()).toEqual([...new Set(said)].sort())
    }
    expect(wrong, "the copy has translations without an agreed form").toBeGreaterThan(0)
  } finally {
    book.close()
  }
})

test("a term shows what is agreed when pointed at, and is changed where it is; every mark of it follows, and ⌘Z", async ({ page, door, sql }) => {
  const { segment, entry } = agreeing(sql)
  await openChapter(page, door, segment.chapterId)
  const mark = source(page, segment.id).locator(`[data-term="${entry.term}"]`).first()
  await mark.scrollIntoViewIfNeeded()
  await mark.hover()
  await expect(page.locator("[data-slot=tooltip-content]")).toContainText(entry.translation)
  await expect(mark).not.toHaveAttribute("data-missing")
  const quiet = await mark.evaluate((el) => getComputedStyle(el).textDecorationColor)
  await expect(mark).toHaveCSS("text-decoration-style", "dotted")
  await mark.click()
  const form = page.locator("[data-term-form]")
  await expect(form).toContainText(entry.term)
  await form.getByRole("textbox", { name: "Korean" }).fill("새로 정한 표기")
  await form.getByRole("textbox", { name: "Korean" }).press("Enter")
  await expect(form).toHaveCount(0)
  // the translation has not the new form: red, and it says so
  await expect(mark).toHaveAttribute("data-missing", entry.term)
  await expect(mark).toHaveCSS("text-decoration-style", "solid")
  expect(await mark.evaluate((el) => getComputedStyle(el).textDecorationColor)).not.toBe(quiet)
  await page.mouse.move(0, 0)
  await mark.hover()
  await expect(page.locator("[data-slot=tooltip-content]")).toContainText("새로 정한 표기 is not in the translation")
  await page.mouse.move(0, 0)
  await page.keyboard.press("ControlOrMeta+z")
  await expect(mark).not.toHaveAttribute("data-missing")
  expect(sql.prepare("SELECT translation FROM glossary WHERE term = ?").get(entry.term)?.translation).toBe(entry.translation)
})

test("a translation that loses the agreed form is marked once it is saved, not while it is being typed", async ({ page, door, sql }) => {
  const { segment, entry } = agreeing(sql)
  await openChapter(page, door, segment.chapterId)
  const mark = source(page, segment.id).locator(`[data-term="${entry.term}"]`).first()
  await target(page, segment.id).click()
  const editor = page.locator(`[data-segment-id="${segment.id}"] [contenteditable=true]`)
  await expect(editor).toBeFocused()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.insertText("아무 표기도 없는 번역")
  await expect(editor).toHaveText("아무 표기도 없는 번역")
  await expect(mark).not.toHaveAttribute("data-missing")
  await page.locator("header").first().click()
  await expect(editor).toHaveCount(0)
  await expect(mark).toHaveAttribute("data-missing", entry.term)
  await page.keyboard.press("ControlOrMeta+z")
  await expect(mark).not.toHaveAttribute("data-missing")
  expect(sql.prepare("SELECT target_text FROM segment WHERE id = ?").get(segment.id)?.target_text).toBe(segment.target)
})

test("a term with no form decided is marked as that, never as missing", async ({ page, door, sql, api }) => {
  const { segment } = agreeing(sql)
  const glossary = glossaryOf(sql)
  const word = segment.source.match(/\b[a-z]{6,}\b/g)!.find((w) => findTerms(w, glossary).length === 0 && !findTerms(segment.source, glossary).some((p) => segment.source.slice(p.start, p.end).includes(w)))!
  await openChapter(page, door, segment.chapterId)
  expect((await api("setGlossaryTerm", { term: word, translation: "", aliases: "", kind: "other", was: null })).status).toBe(200)
  const mark = source(page, segment.id).locator(`[data-term="${word}"]`).first()
  await expect(mark).toHaveAttribute("data-undecided", "true")
  await expect(mark).not.toHaveAttribute("data-missing")
  await mark.hover()
  await expect(page.locator("[data-slot=tooltip-content]")).toContainText("Not decided yet")
  expect((await api("undo", {})).status).toBe(200)
  await expect(mark).toHaveCount(0)
})

test("terms that overlap are one mark, red if any of them is missing, and it says which", async ({ page, door, sql, api }) => {
  const glossary = glossaryOf(sql)
  // a term of two words that a translation agrees with, and the second of them as a term of its own that it does not
  const found = chapterIds(sql).flatMap((id) => segmentsOf(sql, id)).flatMap((s) =>
    findTerms(s.source, glossary).filter((p) => s.target && /^\w+ \w+$/.test(p.entry.term) && s.source.slice(p.start, p.end) === p.entry.term && !missingForms([p.entry], s.target).length).map((p) => ({ s, entry: p.entry })))
    .find(({ entry }) => !glossary.some((e) => e.term.toLowerCase() === entry.term.split(" ")[1]!.toLowerCase()))!
  const inner = found.entry.term.split(" ")[1]!
  await openChapter(page, door, found.s.chapterId)
  const mark = source(page, found.s.id).locator(`[data-term="${found.entry.term}"]`).first()
  await expect(mark).toHaveText(found.entry.term)
  await expect(mark).not.toHaveAttribute("data-missing")
  expect((await api("setGlossaryTerm", { term: inner, translation: "없는 표기", aliases: "", kind: "other", was: null })).status).toBe(200)
  await expect(mark).toHaveAttribute("data-missing", inner)
  await expect(mark).toHaveText(found.entry.term)
  await mark.hover()
  await expect(page.locator("[data-slot=tooltip-content]")).toContainText(`${found.entry.term}: ${found.entry.translation}`)
  await expect(page.locator("[data-slot=tooltip-content]")).toContainText(`${inner}: 없는 표기 is not in the translation`)
  expect((await api("undo", {})).status).toBe(200)
  await expect(mark).not.toHaveAttribute("data-missing")
})

test("words dragged over are selected, not a term opened; and a term is not a stop on the way of Tab", async ({ page, door, sql }) => {
  const { segment, entry } = agreeing(sql)
  await openChapter(page, door, segment.chapterId)
  const mark = source(page, segment.id).locator(`[data-term="${entry.term}"]`).first()
  await mark.scrollIntoViewIfNeeded()
  const box = (await mark.boundingBox())!
  await page.mouse.move(box.x + 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width - 3, box.y + box.height / 2, { steps: 6 })
  await page.mouse.up()
  const selected = await page.evaluate(() => window.getSelection()?.toString() ?? "")
  expect(selected.length).toBeGreaterThan(1)
  expect(segment.source).toContain(selected)
  await page.waitForTimeout(300)
  await expect(page.locator("[data-term-form]")).toHaveCount(0)
  // and on past it, from inside it
  await page.evaluate(() => window.getSelection()?.removeAllRanges())
  await page.mouse.move(box.x + 2, box.y + box.height / 2)
  await page.mouse.down()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height * 2.2, { steps: 6 })
  await page.mouse.up()
  expect(await page.evaluate(() => (window.getSelection()?.toString() ?? "").length)).toBeGreaterThan(entry.term.length)
  await expect(page.locator("[data-term-form]")).toHaveCount(0)
  await expect(page.locator("[data-side=source] [data-term][tabindex]")).toHaveCount(0)
})

test("a click on the translation still puts the caret where it was", async ({ page, door, sql }) => {
  const { segment } = agreeing(sql)
  await openChapter(page, door, segment.chapterId)
  const at = 3
  const place = await target(page, segment.id).evaluate((el, n) => {
    const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!
    const range = document.createRange()
    range.setStart(text, n)
    range.setEnd(text, n + 1)
    const r = range.getBoundingClientRect()
    return { x: r.left + 1, y: r.top + r.height / 2 }
  }, at)
  await page.mouse.click(place.x, place.y)
  await expect(page.locator(`[data-segment-id="${segment.id}"] [contenteditable=true]`)).toBeFocused()
  await page.keyboard.insertText("▮")
  await expect(page.locator(`[data-segment-id="${segment.id}"] [contenteditable=true]`)).toHaveText(`${segment.target!.slice(0, at)}▮${segment.target!.slice(at)}`)
  await page.keyboard.press("Escape")
})
