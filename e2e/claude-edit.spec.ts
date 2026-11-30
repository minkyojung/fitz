// Claude changes some words of a translation: the card shows just that change, and the rest of the paragraph stays.
import { FIXTURE_PARAGRAPHS } from "../server/agent/fixture-book.ts"
import { edited, openPanel, target } from "./claude-writes.ts"
import { expect, test } from "./server.ts"

test.use({ recording: "edit", inventedBook: true })
const [edit] = edited("edit")
const before = FIXTURE_PARAGRAPHS[1]!.target!
const after = before.replace(edit!.quote, edit!.replacement)

test("the card marks only the words that change; allowed, the paragraph shows them at once, and it is taken back from its turn on", async ({ page, door, sql }) => {
  const text = () => sql.prepare("SELECT target_text FROM segment WHERE id = 2").get()?.target_text
  const { panel, composer, ask } = await openPanel(page, door)
  await composer.fill("¶2에서 '등불'을 '가로등'으로만 바꿔 줘.")
  await composer.press("Enter")
  await expect(ask).toHaveCount(1)
  await expect(ask).toContainText("Change words in the translation of ¶2?")
  // the whole translation, the words that change struck out and put in beside each other
  const diff = ask.locator("[data-diff]")
  await expect(diff.locator("del")).toHaveText(["등불은"])
  await expect(diff.locator("ins")).toHaveText(["가로등은"])
  expect(await diff.evaluate((el) => [...el.querySelectorAll("del, ins")].map((n) => n.nodeName))).toEqual(["DEL", "INS"])
  const reads = (drop: string) => diff.evaluate((el, tag) => [...el.childNodes].filter((n) => n.nodeName.toLowerCase() !== tag).map((n) => n.textContent).join("").replace(/\s+/g, " ").trim(), drop)
  expect(await reads("ins")).toBe(before)
  expect(await reads("del")).toBe(after)
  expect(text()).toBe(before)

  await ask.getByRole("button", { name: "Allow", exact: true }).click()
  await expect(ask).toHaveCount(0)
  await expect(target(page, 2)).toContainText(after)
  expect(text()).toBe(after)
  await expect(panel.locator("[data-item=tool][data-status=done]").filter({ hasText: "edit_translation" })).toHaveCount(1)
  await expect(panel.getByRole("button", { name: "Stop" })).toHaveCount(0)

  await panel.getByRole("button", { name: "Undo from here" }).click()
  await expect(target(page, 2)).toContainText(before)
  expect(text()).toBe(before)
  await expect(panel.locator("[data-item=tool][data-undone]")).toHaveCount(1)
})
