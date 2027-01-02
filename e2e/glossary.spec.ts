// The glossary: the book's terms and their agreed forms, read, changed, added and taken away. On a copy of the real book.
import type { DatabaseSync } from "node:sqlite"

import type { Page } from "@playwright/test"

import { expectItemsInset } from "./select-list.ts"
import { expect, test, ofTheRealBook } from "./server.ts"

interface Term { term: string; translation: string; aliases: string; kind: string }
const termsOf = (sql: DatabaseSync): Term[] => sql.prepare("SELECT term, translation, coalesce(aliases, '') aliases, kind FROM glossary ORDER BY term COLLATE NOCASE").all().map((r) => ({ ...r }) as unknown as Term)
const rowOf = (sql: DatabaseSync, term: string) => {
  const r = sql.prepare("SELECT term, translation, coalesce(aliases, '') aliases, kind FROM glossary WHERE term = ?").get(term)
  return r ? ({ ...r } as unknown as Term) : null
}
/** A term no relation uses: one that can be taken away. */
const free = (sql: DatabaseSync) => termsOf(sql).filter((t) => !sql.prepare("SELECT 1 FROM relation WHERE from_term = ? OR to_term = ?").get(t.term, t.term))

async function openGlossary(page: Page, door: string) {
  await page.goto(door)
  await page.getByRole("button", { name: /^Glossary/ }).click()
  const view = page.locator("[data-glossary]")
  await expect(view).toBeVisible()
  const row = (term: string) => view.locator(`tr[data-term="${term}"]`)
  const form = page.locator("[data-term-form]")
  const open = async (term: string) => {
    await row(term).getByRole("button", { name: term, exact: true }).click()
    await expect(form).toBeVisible()
  }
  return {
    view, row, form, open, rows: view.locator("tr[data-term]"),
    korean: form.getByRole("textbox", { name: "Korean" }), also: form.getByRole("textbox", { name: "Also accepted" }), newTerm: form.getByRole("textbox", { name: "Term" }),
    error: form.getByRole("alert"),
  }
}
/** ⌘Z with the keys in no field: the book's. */
async function undo(page: Page) {
  await page.locator("header").first().click()
  await page.keyboard.press("ControlOrMeta+z")
}

test("the glossary is in the sidebar: every term with its forms, its kind and how many paragraphs it is in; a chapter leaves it", async ({ page, door, sql }) => {
  ofTheRealBook()
  const { view, rows, row } = await openGlossary(page, door)
  const terms = termsOf(sql)
  await expect(rows).toHaveCount(terms.length)
  const decided = terms.filter((t) => t.translation)
  for (const t of [decided[0]!, decided.find((x) => x.aliases)!, decided.at(-1)!]) {
    await expect(row(t.term).locator("td").nth(0)).toHaveText(t.term)
    await expect(row(t.term).locator("td").nth(1)).toHaveText(t.translation)
    await expect(row(t.term).locator("td").nth(2)).toHaveText(t.aliases)
    await expect(row(t.term).locator("td").nth(3)).toHaveText(t.kind)
  }
  // while it is open no chapter and no stage is the current one, and the breadcrumb says where this is
  await expect(page.getByRole("button", { name: /^Glossary/ })).toHaveAttribute("aria-current", "true")
  await expect(page.locator("[data-stage] [aria-current], [data-chapter-id] [aria-current]")).toHaveCount(0)
  await expect(page.locator("[data-slot=breadcrumb-page]")).toHaveText("Glossary")
  await page.locator("[data-chapter-id] button").nth(1).click()
  await expect(view).toHaveCount(0)
  await expect(page.locator("[data-stage=translate] button")).toHaveAttribute("aria-current", "true")
  await expect(page.locator("[data-chapter-id] button").nth(1)).toHaveAttribute("aria-current", "true")
})

test("the list is narrowed by what is typed: the term, its form or an alias; none says so", async ({ page, door, sql }) => {
  ofTheRealBook()
  const { view, rows } = await openGlossary(page, door)
  const terms = termsOf(sql)
  const filter = view.getByRole("textbox", { name: "Filter terms" })
  const matching = (needle: string) => terms.filter((t) => `${t.term} ${t.translation} ${t.aliases}`.toLowerCase().includes(needle.toLowerCase())).length
  for (const needle of [terms[3]!.term.slice(0, 3).toUpperCase(), terms[5]!.translation.slice(0, 2), terms.find((t) => t.aliases)!.aliases.split(",")[0]!]) {
    await filter.fill(needle)
    await expect(rows).toHaveCount(matching(needle))
    await expect(view).toContainText(`${matching(needle)} of ${terms.length}`)
  }
  await filter.fill("zzqq")
  await expect(rows).toHaveCount(0)
  await expect(view).toContainText("No term matches")
  await filter.press("Escape")
  await expect(rows).toHaveCount(terms.length)
})

test("a term is changed in its form: Enter saves, and ⌘Z takes it back", async ({ page, door, sql }) => {
  const { row, form, open, korean, also } = await openGlossary(page, door)
  const was = termsOf(sql).find((t) => t.translation && !t.aliases)!
  await open(was.term)
  await expect(korean).toBeFocused()
  await expect(korean).toHaveValue(was.translation)
  await korean.fill("새 표기")
  await also.fill(" 다른 표기,또 다른 ")
  await also.press("Enter")
  await expect(form).toHaveCount(0)
  await expect(row(was.term).locator("td").nth(1)).toHaveText("새 표기")
  expect(rowOf(sql, was.term)).toEqual({ ...was, translation: "새 표기", aliases: "다른 표기, 또 다른" })
  await undo(page)
  await expect(row(was.term).locator("td").nth(1)).toHaveText(was.translation)
  expect(rowOf(sql, was.term)).toEqual(was)
})

test("a click outside saves as leaving an editor does; Escape does not; nothing changed writes nothing", async ({ page, door, sql }) => {
  const { view, row, form, open, korean } = await openGlossary(page, door)
  const was = termsOf(sql).find((t) => t.translation)!
  const ops = () => Number(sql.prepare("SELECT count(*) n FROM ops").get()?.n)
  const before = ops()
  await open(was.term)
  await korean.fill("버릴 표기")
  await korean.press("Escape")
  await expect(form).toHaveCount(0)
  expect(rowOf(sql, was.term)).toEqual(was)
  await open(was.term)
  await expect(korean).toHaveValue(was.translation)
  await view.getByRole("heading").click()
  await expect(form).toHaveCount(0)
  expect(ops()).toBe(before)
  await open(was.term)
  await korean.fill("밖을 눌러 저장")
  await view.getByRole("heading").click()
  await expect(form).toHaveCount(0)
  await expect(row(was.term).locator("td").nth(1)).toHaveText("밖을 눌러 저장")
  // another term opened with this one changed: this one is saved
  const other = termsOf(sql).filter((t) => t.translation && t.term !== was.term)[0]!
  await open(was.term)
  await korean.fill("다른 용어로 옮겨 가며 저장")
  await row(other.term).getByRole("button", { name: other.term, exact: true }).click()
  await expect(row(was.term).locator("td").nth(1)).toHaveText("다른 용어로 옮겨 가며 저장")
  await page.keyboard.press("Escape")
  await undo(page)
  await undo(page)
  await expect.poll(() => rowOf(sql, was.term)).toEqual(was)
})

test("the kind is chosen from a list, which does not close the form; Enter while Korean is being composed does not save", async ({ page, door, sql }) => {
  const { form, open, korean } = await openGlossary(page, door)
  const was = termsOf(sql).find((t) => t.translation && t.kind === "other")!
  await open(was.term)
  await form.getByRole("combobox", { name: "Kind" }).click()
  await expectItemsInset(page)
  await page.getByRole("option", { name: "place" }).click()
  await expect(form).toBeVisible()
  expect(rowOf(sql, was.term)).toEqual(was)
  await korean.fill("")
  const ime = await page.context().newCDPSession(page)
  await ime.send("Input.imeSetComposition", { text: "한", selectionStart: 1, selectionEnd: 1 })
  await ime.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 })
  await page.waitForTimeout(200)
  await expect(form).toBeVisible()
  expect(rowOf(sql, was.term)).toEqual(was)
  await korean.fill(was.translation)
  await form.getByRole("button", { name: "Save" }).click()
  await expect(form).toHaveCount(0)
  expect(rowOf(sql, was.term)).toEqual({ ...was, kind: "place" })
  await undo(page)
  await expect.poll(() => rowOf(sql, was.term)).toEqual(was)
})

test("a term changed elsewhere meanwhile is not written over unseen: what was typed stays, what is there is said, and saving again replaces it", async ({ page, door, sql, api, complaints }) => {
  const { view, form, open, korean, error, row } = await openGlossary(page, door)
  const was = termsOf(sql).find((t) => t.translation)!
  await open(was.term)
  await korean.fill("내 표기")
  const { term, ...saw } = was
  expect((await api("setGlossaryTerm", { term, ...saw, translation: "남의 표기", was: saw })).status).toBe(200)
  await expect(row(term).locator("td").nth(1)).toHaveText("남의 표기")
  await expect(korean, "what is being typed is not replaced").toHaveValue("내 표기")
  // left by a click outside, it cannot be saved: it stays open, with the reason
  await view.getByRole("heading").click()
  await expect(error).toContainText("changed since it was read")
  await expect(error).toContainText("남의 표기")
  await page.waitForTimeout(500) // longer than it takes to close
  await expect(form).toBeVisible()
  await expect(korean).toHaveValue("내 표기")
  expect(rowOf(sql, term)?.translation).toBe("남의 표기")
  expect(complaints.splice(0).join("\n")).toMatch(/409/)
  await korean.press("Enter")
  await expect(form).toHaveCount(0)
  expect(rowOf(sql, term)?.translation).toBe("내 표기")
  // refused on the way to another term: what was typed is said, not lost
  await open(term)
  await korean.fill("잃으면 안 되는 표기")
  expect((await api("setGlossaryTerm", { term, ...saw, translation: "또 남의 표기", was: { ...saw, translation: "내 표기" } })).status).toBe(200)
  const other = termsOf(sql).find((t) => t.term !== term)!
  await row(other.term).getByRole("button", { name: other.term, exact: true }).click()
  await expect(page.getByText(`“${term}” was not saved`)).toBeVisible()
  await expect(page.getByText(/잃으면 안 되는 표기/)).toBeVisible()
  expect(rowOf(sql, term)?.translation).toBe("또 남의 표기")
  expect(complaints.splice(0).join("\n")).toMatch(/409/)
  await page.keyboard.press("Escape")
  await undo(page)
  await undo(page)
  await undo(page)
  await expect.poll(() => rowOf(sql, term)).toEqual(was)
})

test("a term is taken away and ⌘Z brings it back; one a relation uses stays, and the reason is said", async ({ page, door, sql, complaints }) => {
  ofTheRealBook()
  const { form, open, error, row, rows } = await openGlossary(page, door)
  const count = termsOf(sql).length
  const gone = free(sql)[0]!
  await open(gone.term)
  await form.getByRole("button", { name: "Remove" }).click()
  await expect(form).toHaveCount(0)
  await expect(rows).toHaveCount(count - 1)
  expect(rowOf(sql, gone.term)).toBe(null)
  await expect(page.getByText(`“${gone.term}” was taken out of the glossary`)).toBeVisible()
  await undo(page)
  await expect(row(gone.term)).toBeVisible()
  expect(rowOf(sql, gone.term)).toEqual(gone)

  const used = String(sql.prepare("SELECT from_term t FROM relation LIMIT 1").get()?.t)
  await open(used)
  await form.getByRole("button", { name: "Remove" }).click()
  await expect(error).toContainText("relation")
  await expect(form).toBeVisible()
  expect(rowOf(sql, used)).not.toBe(null)
  expect(complaints.splice(0).join("\n")).toMatch(/409/)
})

test("a term is added, first in the list while its form is not decided; one that is there already is not added again", async ({ page, door, sql, complaints }) => {
  const { view, form, rows, row, newTerm, korean, error } = await openGlossary(page, door)
  const count = termsOf(sql).length
  const badge = page.locator("[data-glossary-undecided]")
  await expect(badge).toHaveCount(0)
  await view.getByRole("button", { name: "Add term" }).click()
  await expect(newTerm).toBeFocused()
  await newTerm.press("Enter")
  await expect(form, "a term has to be something").toBeVisible()
  await newTerm.fill("zzq unheard of")
  await newTerm.press("Enter")
  await expect(form).toHaveCount(0)
  await expect(rows).toHaveCount(count + 1)
  await expect(rows.first()).toHaveAttribute("data-term", "zzq unheard of")
  await expect(rows.first()).toContainText("Not decided")
  await expect(badge).toHaveText("1")
  expect(rowOf(sql, "zzq unheard of")).toEqual({ term: "zzq unheard of", translation: "", aliases: "", kind: "other" })
  // decided, it goes to its place in the list
  await row("zzq unheard of").getByRole("button", { name: "zzq unheard of" }).click()
  await korean.fill("금시초문")
  await korean.press("Enter")
  await expect(rows.last()).toHaveAttribute("data-term", "zzq unheard of")
  await expect(badge).toHaveCount(0)

  await view.getByRole("button", { name: "Add term" }).click()
  await newTerm.fill("ZZQ Unheard Of")
  await newTerm.press("Enter")
  await expect(error).toContainText("is in the glossary as “zzq unheard of”")
  expect(complaints.splice(0).join("\n")).toMatch(/409/)
  await newTerm.press("Escape")
  await undo(page)
  await undo(page)
  await expect(rows).toHaveCount(count)
})

test("how many paragraphs a term is in leads to the first of them, in Translate", async ({ page, door, api }) => {
  const { row } = await openGlossary(page, door)
  const listed = (await api("listGlossary", {})).body as { term: string; mentions: number; first: { segmentId: number; chapterId: number } | null }[]
  const far = listed.filter((t) => t.first && t.mentions > 2).sort((a, b) => b.first!.segmentId - a.first!.segmentId)[0]!
  await expect(row(far.term).locator("td").nth(4)).toHaveText(String(far.mentions))
  await row(far.term).getByRole("button", { name: `First of ${far.mentions}` }).click()
  await expect(page.locator("[data-glossary]")).toHaveCount(0)
  await expect(page.locator(`[data-chapter-id="${far.first!.chapterId}"] button`)).toHaveAttribute("aria-current", "true")
  await expect(page.locator(`[data-segment-id="${far.first!.segmentId}"]`)).toBeInViewport()
  const none = listed.find((t) => !t.first)
  if (none) {
    await page.getByRole("button", { name: /^Glossary/ }).click()
    await expect(row(none.term).locator("td").nth(4).getByRole("button")).toHaveCount(0)
  }
})

test("what another writer changes shows in the glossary as it is", async ({ page, door, sql, api }) => {
  const { row, rows } = await openGlossary(page, door)
  const count = termsOf(sql).length
  expect((await api("setGlossaryTerm", { term: "zzq other", translation: "남의 용어", aliases: "", kind: "other", was: null })).status).toBe(200)
  await expect(rows).toHaveCount(count + 1)
  await expect(row("zzq other").locator("td").nth(1)).toHaveText("남의 용어")
  expect((await api("undo", {})).status).toBe(200)
  await expect(rows).toHaveCount(count)
})

// ── a form filled in and not saved (docs/view-state.md §3.3) ──

test("a term's form filled in and not saved opens again after a reload, as it was filled in: Escape lets it go, Save saves it", async ({ page, door, sql, api }) => {
  const t = free(sql).at(-3)!
  const g = await openGlossary(page, door)
  await g.open(t.term)
  await g.korean.fill("고치다 만 형태")
  // loaded again at once: kept as the page goes
  await page.reload()
  await expect(g.form).toBeVisible()
  await expect(g.korean).toHaveValue("고치다 만 형태")
  expect(rowOf(sql, t.term)).toEqual(t)
  await page.keyboard.press("Escape")
  await expect(g.form).toBeHidden()
  await page.reload()
  await expect(g.row(t.term)).toBeVisible()
  await expect(g.form).toHaveCount(0)
  expect(rowOf(sql, t.term)).toEqual(t)

  await g.open(t.term)
  await g.korean.fill("고친 형태")
  await page.reload()
  await expect(g.korean).toHaveValue("고친 형태")
  await g.form.getByRole("button", { name: "Save" }).click()
  await expect.poll(() => rowOf(sql, t.term)?.translation).toBe("고친 형태")
  await expect(g.form).toBeHidden()
  await page.reload()
  await expect(g.row(t.term)).toBeVisible()
  await expect(g.form).toHaveCount(0)
  expect((await api("undo", {})).status).toBe(200)
  await expect.poll(() => rowOf(sql, t.term)).toEqual(t)
})

test("a new term filled in and not added opens again after a reload; Escape lets it go", async ({ page, door, sql }) => {
  const before = termsOf(sql)
  const g = await openGlossary(page, door)
  await g.view.getByRole("button", { name: "Add term" }).click()
  await g.newTerm.fill("Unsaved Term")
  await g.korean.fill("미정")
  await page.reload()
  await expect(g.newTerm).toHaveValue("Unsaved Term")
  await expect(g.korean).toHaveValue("미정")
  await page.keyboard.press("Escape")
  await page.reload()
  await expect(g.view).toBeVisible()
  await expect(g.form).toHaveCount(0)
  expect(termsOf(sql)).toEqual(before)
})

test("a term's form opened from its mark in a chapter opens again there after a reload", async ({ page, door, sql }) => {
  const { id } = sql.prepare("SELECT chapter_id id FROM segment GROUP BY chapter_id ORDER BY count(*) DESC LIMIT 1").get()!
  await page.goto(door)
  await page.locator(`[data-chapter-id="${id}"] button`).click()
  // the chapter left shows until the one gone to is there: its marks once it is
  await expect(page.locator(`[data-chapter-id="${id}"] button`)).toHaveAttribute("aria-current", "true")
  const mark = page.locator("[data-body] mark[data-term-trigger]").first()
  const term = (await mark.getAttribute("data-term-trigger"))!
  const was = rowOf(sql, term)
  await mark.click()
  const form = page.locator("[data-term-form]")
  const korean = form.getByRole("textbox", { name: "Korean" })
  await korean.fill("장에서 고치다 만 형태")
  await page.reload()
  await expect(form).toBeVisible()
  await expect(korean).toHaveValue("장에서 고치다 만 형태")
  await expect(form).toContainText(term)
  await page.keyboard.press("Escape")
  await expect(form).toBeHidden()
  expect(rowOf(sql, term)).toEqual(was)
})
