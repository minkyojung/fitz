// A model that declined to answer, and another that answered in its place; a line Claude Code put in the conversation.
// Neither can be recorded (a refusal cannot be asked for, and should not be): the recording is talk's, with two lines
// added by hand as the SDK's types say (0.3.332) — after the first turn's thinking, a fallback to Sonnet 5.5 for the
// session that takes that thinking back, and a notice (fixtures/declined.made.jsonl). What is folded of them, and how,
// is tested in fold.test.ts; how the host follows the model, in host.test.ts.
import { openPanel } from "./claude-writes.ts"
import { expect, test } from "./server.ts"

test.use({ recording: "declined.made" })

test("a refusal answered by another model is said where it was, what was taken back is gone, and the model is that one", async ({ page, door }) => {
  const { panel, composer } = await openPanel(page, door)
  await composer.fill("첫 장을 읽어 줘.")
  await composer.press("Enter")
  await expect(panel.locator("[data-item=text]")).toHaveCount(1)
  await expect(panel.locator("[data-item=refusal]")).toHaveText("Opus 5.5 declined this · Sonnet 5.5 answered")
  await expect(panel.locator("[data-item=notice]")).toHaveText("Context left until auto-compact: 12%")
  // the declined model's thinking was taken back
  await expect(panel.locator("[data-item=thinking]")).toHaveCount(0)
  await expect(panel.getByRole("button", { name: /^Model and effort/ })).toHaveAccessibleName("Model and effort: Sonnet 5.5, Medium")
})
