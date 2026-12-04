// What is said to Claude goes with where the translator was (docs/assistant.md §13): the paragraph they were editing,
// or the words they chose — kept though the panel takes the keys, which closes the editor and lets the words go. On the
// invented book, with a recording that answers in Claude Code's place.
import type { Locator, Page } from "@playwright/test"

import { expect, test } from "./server.ts"

test.use({ recording: "place", inventedBook: true })

/** Double-click a word of a paragraph's source, as a person chooses it. */
async function chooseWord(page: Page, side: Locator, word: string) {
  const at = await side.evaluate((root, w) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      const i = node.data.search(new RegExp(`\\b${w}\\b`))
      if (i === -1) continue
      const range = document.createRange()
      range.setStart(node, i)
      range.setEnd(node, i + w.length)
      const r = range.getBoundingClientRect()
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
    }
    return null
  }, word)
  expect(at, `${word} is on the screen`).not.toBeNull()
  await page.mouse.dblclick(at!.x, at!.y)
}

test("a message carries where the translator was: the paragraph they were editing, then the words they chose", async ({ page, door }) => {
  // what the page sends over the live channel
  const sent: { place?: { chapterId: number; onScreen: [number, number] | null; at: unknown } }[] = []
  page.on("websocket", (ws) => ws.on("framesent", ({ payload }) => {
    const message = JSON.parse(String(payload))
    if (message.type === "send") sent.push(message)
  }))
  await page.goto(door)
  const third = page.locator('[data-segment-id="3"]')
  await expect(third).toBeVisible()
  await page.getByRole("button", { name: "Claude" }).click()
  const composer = page.locator("[data-claude]").getByRole("textbox", { name: "Message Claude" })

  // in ¶3's translation; going to the panel closes the editor, and where it was stays
  await third.locator("[data-side=target]").click()
  await expect(third.locator("[contenteditable=true]")).toBeFocused()
  await composer.click()
  await expect(third.locator("[contenteditable=true]")).toHaveCount(0)
  await composer.fill("이거 무슨 뜻인지 한 문장으로 말해 줘.")
  await composer.press("Enter")
  await expect.poll(() => sent.length).toBe(1)
  const { chapterId, onScreen, at } = sent[0]!.place!
  expect({ chapterId, at }).toEqual({ chapterId: 1, at: { segmentId: 3, side: "target", words: null } })
  // the chapter opens at its top: what is on screen runs from its first paragraph past the third
  expect(onScreen![0]).toBe(1)
  expect(onScreen![1]).toBeGreaterThanOrEqual(3)
  await expect(page.locator("[data-claude] [data-item=user]")).toHaveCount(1)

  // words chosen in ¶5's source; the panel taking the keys lets them go, and they stay as where the translator was
  await chooseWord(page, page.locator('[data-segment-id="5"] [data-side=source]'), "finally")
  await composer.click()
  await composer.fill("그럼 이건?")
  await composer.press("Enter")
  await expect.poll(() => sent.length).toBe(2)
  expect(sent[1]!.place!.at).toEqual({ segmentId: 5, side: "source", words: "finally" })
})
