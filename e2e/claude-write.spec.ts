// Claude's writes in the browser: asked about first, shown at once when allowed, and taken back from a turn on.
import { openPanel, target, written } from "./claude-writes.ts"
import { expect, test, ofTheRealBook } from "./server.ts"

test.use({ recording: "write", inventedBook: true })
const [third, fourth] = written("write")

test("a write is shown before it is made, appears in the book when allowed, and is taken back from its turn on", async ({ page, door, sql, api, complaints }) => {
  ofTheRealBook()
  const text = (id: number) => sql.prepare("SELECT target_text FROM segment WHERE id = ?").get(id)?.target_text
  const { panel, composer, ask } = await openPanel(page, door)
  await composer.fill("¶3을 옮겨서 넣어 줘.")
  await composer.press("Enter")
  // Claude asks: what it would write, and nothing is written yet
  await expect(ask).toHaveCount(1)
  await expect(ask).toContainText("¶3")
  await expect(ask.locator("[data-diff]")).toHaveText(third!.text)
  await expect(panel.getByRole("button", { name: "Stop" })).toBeVisible()
  expect(text(3)).toBe(null)
  await expect(target(page, 3)).not.toContainText(third!.text)
  // the question is still there when the page is loaded again
  await page.reload()
  await expect(ask).toHaveCount(1)
  await expect(ask.locator("[data-diff]")).toHaveText(third!.text)

  await ask.getByRole("button", { name: "Allow", exact: true }).click()
  await expect(ask).toHaveCount(0)
  // it is in the book, and on the page without a reload
  await expect(target(page, 3)).toContainText(third!.text)
  expect(text(3)).toBe(third!.text)
  await expect(panel.locator("[data-item=tool][data-tool=set_translation][data-status=done]")).toHaveCount(1)
  await expect(panel.getByRole("button", { name: "Stop" })).toHaveCount(0)

  // nothing was wrong with it: checked, and said in a word
  await expect(panel.locator("[data-verdict]")).toHaveText(["Checked ¶3"])

  // a second turn, allowed too; there is no allowing for the rest of the conversation (docs/proposals.md §3)
  await composer.fill("¶4도 넣어 줘.")
  await composer.press("Enter")
  await expect(ask).toHaveCount(1)
  await expect(ask).toContainText("¶4")
  await expect(ask.getByRole("button", { name: "Always allow" })).toHaveCount(0)
  await ask.getByRole("button", { name: "Allow", exact: true }).click()
  await expect(target(page, 4)).toContainText(fourth!.text)
  await expect(panel.getByRole("button", { name: "Stop" })).toHaveCount(0)

  // each turn that wrote can be taken back from; from the first, both go
  const undo = panel.getByRole("button", { name: "Undo changes" })
  await expect(undo).toHaveCount(2)
  // not over a change the translator made since: then none of them is taken back, and the reason is said
  const mine = await api("updateSegment", { id: 4, patch: { targetDoc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "번역자가 고친 번역" }] }] } }, expectVersion: Number(sql.prepare("SELECT version FROM segment WHERE id = 4").get()?.version) })
  expect(mine.status).toBe(200)
  await expect(target(page, 4)).toContainText("번역자가 고친 번역")
  await undo.first().click()
  await expect(page.getByText("Claude's changes were not taken back")).toBeVisible()
  await expect(page.getByText("You changed ¶4 after this")).toBeVisible()
  expect(text(3)).toBe(third!.text)
  expect(complaints.splice(0).join("\n")).toMatch(/409/)
  // the translator's change taken back, Claude's can be
  expect((await api("undo", {})).body).not.toBe(null)
  await expect(target(page, 4)).toContainText(fourth!.text)
  await undo.first().click()
  await expect(target(page, 3)).not.toContainText(third!.text)
  await expect(target(page, 4)).not.toContainText(fourth!.text)
  expect([text(3), text(4)]).toEqual([null, null])
  await expect(undo).toHaveCount(0)
  await expect(panel.locator("[data-item=tool][data-undone]")).toHaveCount(2)
  // and it is Claude's own history: the translator's undo has nothing to take back
  expect(sql.prepare("SELECT count(*) n FROM ops WHERE actor = 'agent' AND undone = 1").get()?.n).toBe(2)
})
