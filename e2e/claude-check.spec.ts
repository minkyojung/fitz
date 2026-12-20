// A translation without the glossary's form is sent back when Claude would end its turn: the fix is asked about in the
// same turn, before the turn is over.
import { edited, openPanel, target, written } from "./claude-writes.ts"
import { expect, test } from "./server.ts"

test.use({ recording: "check", inventedBook: true })
const [first] = written("check")
const [fix] = edited("check")

test("what is wrong goes back to Claude, whose fix is asked about in the same turn; the verdict is kept with it", async ({ page, door, sql, api }) => {
  const { panel, composer, ask } = await openPanel(page, door)
  await composer.fill("¶5를 옮겨서 넣어 줘.")
  await composer.press("Enter")
  await expect(ask).toContainText("Write the translation of ¶5?")
  await ask.getByRole("button", { name: "Allow", exact: true }).click()
  await expect(target(page, 5)).toContainText(first!.text)
  // sent back: still the same turn, and Claude asks to change just the word
  await expect(ask).toContainText("Change words in the translation of ¶5?")
  await expect(panel.getByRole("button", { name: "Stop" })).toBeVisible()
  await ask.getByRole("button", { name: "Allow", exact: true }).click()
  await expect(target(page, 5)).toContainText(first!.text.replace(fix!.quote, fix!.replacement))
  await expect(panel.getByRole("button", { name: "Stop" })).toHaveCount(0)
  // what the app sent back is not shown as something the translator said
  await expect(panel.locator("[data-item=user]")).toHaveCount(1)
  await expect(panel).not.toContainText("fitz checked")
  const version = () => Number(sql.prepare("SELECT version FROM segment WHERE id = 5").get()?.version)
  expect(JSON.parse(String(sql.prepare("SELECT checks FROM agent_turn").get()?.checks))).toEqual({ checked: [5], rounds: [[{ segmentId: 5, kind: "term", term: "inspector", forms: ["감찰관"] }], []], versions: { 5: version() } })
  // the verdict under the turn: checked, and that it had been sent back — still there when the page is loaded again
  const verdict = panel.locator("[data-verdict]")
  await expect(verdict).toHaveText("Checked ¶5 · sent back once")
  await expect(verdict).toHaveAttribute("data-verdict", "passed")
  await page.reload()
  await expect(verdict).toHaveText("Checked ¶5 · sent back once")
  // changed by the translator after it was checked, ¶5 is not what the verdict was on, and it says so
  const changed = panel.locator("[data-verdict-changed]")
  await expect(changed).toHaveCount(0)
  expect((await api("updateSegment", { id: 5, patch: { targetDoc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "번역자가 고친 번역" }] }] } }, expectVersion: version() })).status).toBe(200)
  await expect(changed).toHaveText("¶5 has changed since it was checked")
  expect((await api("undo", {})).status).toBe(200)
  // both writes are of the one turn, and go back with it — and with them the verdict on what is no longer in the book
  await expect(panel.getByRole("button", { name: "Undo changes" })).toHaveCount(1)
  await panel.getByRole("button", { name: "Undo changes" }).click()
  await expect(target(page, 5)).toContainText("Not translated")
  await expect(panel.locator("[data-item=tool][data-undone]")).toHaveCount(2)
  await expect(verdict).toHaveCount(0)
})
