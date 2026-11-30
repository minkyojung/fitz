// A translation without the glossary's form is sent back when Claude would end its turn: the fix is asked about in the
// same turn, before the turn is over.
import { edited, openPanel, target, written } from "./claude-writes.ts"
import { expect, test } from "./server.ts"

test.use({ recording: "check", inventedBook: true })
const [first] = written("check")
const [fix] = edited("check")

test("what is wrong goes back to Claude, whose fix is asked about in the same turn; the verdict is kept with it", async ({ page, door, sql }) => {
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
  expect(JSON.parse(String(sql.prepare("SELECT checks FROM agent_turn").get()?.checks))).toEqual({ checked: [5], rounds: [[{ segmentId: 5, kind: "term", term: "inspector", forms: ["감찰관"] }], []] })
  // both writes are of the one turn, and go back with it
  await expect(panel.getByRole("button", { name: "Undo from here" })).toHaveCount(1)
  await panel.getByRole("button", { name: "Undo from here" }).click()
  await expect(target(page, 5)).toContainText("Not translated")
})
