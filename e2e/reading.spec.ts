// The book's own words: drawn in the book's fonts (Literata for the English, Noto Serif KR for the Korean, digits and
// Latin letters in it included), the app's own words in Inter; and an editor opened on a paragraph moves none of its
// lines — the reader and the editor share one rule, `.reading` (app/src/index.css).
import type { CDPSession, Locator, Page } from "@playwright/test"

import { expect, test, ofTheRealBook } from "./server.ts"

/** Where each line of the text in `el` begins: the index of its first character, and its place and height within the
 *  paragraph's row. The same text, laid out the same way, gives the same lines. */
const lines = (el: Locator) =>
  el.evaluate((root) => {
    const row = root.closest("article")!.getBoundingClientRect()
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const range = document.createRange()
    const found: { at: number; top: number; left: number; height: number }[] = []
    let index = 0
    let lastTop = -Infinity
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      for (let i = 0; i < node.data.length; i++, index++) {
        if (/\s/.test(node.data[i]!)) continue
        range.setStart(node, i)
        range.setEnd(node, i + 1)
        const r = range.getBoundingClientRect()
        if (!r.height) continue
        const top = Math.round(r.top - row.top)
        if (top > lastTop + 2) found.push({ at: index, top, left: Math.round(r.left - row.left), height: Math.round(r.height) })
        lastTop = Math.max(lastTop, top)
      }
    }
    return found
  })

/** Open an editor on the side `side` of the row, measure, and leave it without a change. */
async function linesWhileEditing(page: Page, row: Locator, side: "source" | "target") {
  await row.locator(`[data-side=${side}]`).click({ position: { x: 1, y: 6 } })
  const editor = row.locator("[contenteditable=true]")
  await expect(editor).toBeFocused()
  const measured = await lines(editor)
  await page.keyboard.press("Escape")
  await expect(editor).toHaveCount(0)
  return measured
}

/** The fonts the browser drew the text directly in the element `selector` with (CSS.getPlatformFontsForNode). */
async function fontsOf(cdp: CDPSession, selector: string): Promise<string[]> {
  const { root } = await cdp.send("DOM.getDocument", { depth: -1 })
  const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector })
  expect(nodeId, `${selector} is on the page`).toBeGreaterThan(0)
  const { fonts } = await cdp.send("CSS.getPlatformFontsForNode", { nodeId })
  return fonts.map((f) => f.familyName)
}

for (const width of [1280, 900]) {
  test(`opening a translation to edit moves none of its lines, ${width} px wide: a long one, one of several paragraphs, a heading, one with notes`, async ({ page, door, sql }) => {
    ofTheRealBook()
    await page.setViewportSize({ width, height: 900 })
    const pick = (where: string) => sql.prepare(`SELECT id, chapter_id FROM segment WHERE target_doc IS NOT NULL AND ${where} ORDER BY length(target_text) DESC LIMIT 1`).get()!
    // and one with notes marked in it: a mark takes no room
    const picked = [pick("kind = 'paragraph'"), pick(`target_text LIKE '%' || char(10) || '%'`), pick("kind = 'heading'"), pick("id IN (SELECT segment_id FROM note WHERE tgt_exact IS NOT NULL GROUP BY segment_id HAVING count(*) > 1)")]
    await page.goto(door)
    for (const p of picked) {
      await page.locator(`[data-chapter-id="${p.chapter_id}"] button`).click()
      const row = page.locator(`[data-segment-id="${p.id}"]`)
      await row.scrollIntoViewIfNeeded()
      const read = await lines(row.locator("[data-side=target]"))
      expect(read.length, `¶${p.id} is drawn`).toBeGreaterThan(0)
      expect(await linesWhileEditing(page, row, "target"), `¶${p.id}, ${read.length} line(s)`).toEqual(read)
    }
  })
}

test("opening a source to edit on the review stage moves none of its lines", async ({ page, door, sql }) => {
  ofTheRealBook()
  const p = sql.prepare("SELECT id, chapter_id FROM segment ORDER BY length(source_text) DESC LIMIT 1").get()!
  await page.goto(door)
  await page.locator("[data-stage=review] button").click()
  await page.locator(`[data-chapter-id="${p.chapter_id}"] button`).click()
  const row = page.locator(`[data-segment-id="${p.id}"]`)
  await row.scrollIntoViewIfNeeded()
  const read = await lines(row.locator("[data-side=source]"))
  expect(read.length).toBeGreaterThan(1)
  expect(await linesWhileEditing(page, row, "source")).toEqual(read)
})

test("the book's words are drawn in the book's fonts, the app's own in Inter", async ({ page, door, sql }) => {
  const p = sql.prepare("SELECT id, chapter_id FROM segment WHERE target_doc IS NOT NULL AND kind = 'paragraph' AND target_text GLOB '*[0-9A-Za-z]*' ORDER BY length(target_text) DESC LIMIT 1").get()!
  await page.goto(door)
  await page.locator(`[data-chapter-id="${p.chapter_id}"] button`).click()
  await expect(page.locator(`[data-segment-id="${p.id}"]`)).toBeVisible()
  const cdp = await page.context().newCDPSession(page)
  await cdp.send("DOM.enable")
  await cdp.send("CSS.enable")
  const row = `[data-segment-id="${p.id}"]`
  expect(await fontsOf(cdp, `${row} [data-side=source] p`)).toEqual(["Literata"])
  // a variable font is named by its file's first instance (Noto Serif KR's is ExtraLight); the weight is the axis's,
  // set by the paragraph's own
  const korean = await fontsOf(cdp, `${row} [data-side=target] p`)
  expect(korean, "the Korean, and the Latin letters and digits in it").toHaveLength(1)
  expect(korean[0]).toMatch(/^Noto Serif KR\b/)
  expect(await page.locator(`${row} [data-side=target] p`).first().evaluate((el) => getComputedStyle(el).fontWeight)).toBe("400")
  expect(await fontsOf(cdp, `[data-chapter-id="${p.chapter_id}"] button span`)).toEqual(["Inter"])
})

test("a wide window keeps the source and its translation side by side in the middle, each a line's measure wide, the room left on either side", async ({ page, door }) => {
  const columns = async () =>
    page.locator("[data-segment-id]").first().evaluate((row) => {
      const [source, , target] = [...row.children].map((el) => el.getBoundingClientRect())
      const body = row.parentElement!.getBoundingClientRect()
      return { source: Math.round(source!.width), target: Math.round(target!.width), between: Math.round(target!.left - source!.right), left: Math.round(source!.left - body.left), right: Math.round(body.right - target!.right) }
    })
  await page.setViewportSize({ width: 2400, height: 900 })
  await page.goto(door)
  await expect(page.locator("[data-segment-id]").first()).toBeVisible()
  const wide = await columns()
  // 38rem each, as the book's lines are; between them the paragraph's dot and its gaps; the rest on either side alike
  expect([wide.source, wide.target]).toEqual([608, 608])
  expect(wide.between).toBe(16 + 6 + 16)
  expect(Math.abs(wide.left - wide.right)).toBeLessThanOrEqual(1)
  expect(wide.left).toBeGreaterThan(100)
  // a narrow one: the two share it, half each, as before
  await page.setViewportSize({ width: 1100, height: 900 })
  await expect.poll(async () => (await columns()).source).toBeLessThan(608)
  const narrow = await columns()
  expect(Math.abs(narrow.source - narrow.target)).toBeLessThanOrEqual(1)
  expect(narrow.between).toBe(16 + 6 + 16)
})
