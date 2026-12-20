// The model and effort a conversation's Claude is run at, chosen in the place to write: kept, and as the server says.
// A recording answers in place of Claude Code; the models it offers are the stand-in's (server/agent/stub-session.ts:
// Opus 5.5 at every effort, Haiku 5.5 up to high), known before any turn, as a Claude Code started to ask says them. Which models are offered, and how an effort is fitted to a model,
// are tested in models.test.ts; how the host keeps and applies a choice, in host.test.ts.
import { openPanel } from "./claude-writes.ts"
import { expect, test } from "./server.ts"

test.use({ recording: "talk" })

test("the model and effort are chosen in the place to write, kept, and as the server says them", async ({ page, door }) => {
  const { panel, composer } = await openPanel(page, door)
  const button = panel.getByRole("button", { name: /^Model and effort/ })
  const popover = page.locator("[data-slot=popover-content]")

  // a new conversation is at the defaults, and every model offered is offered before anything is said
  await expect(button).toHaveAccessibleName("Model and effort: Opus 5.5, Medium")
  await button.click()
  await expect(popover.getByRole("group", { name: "Model" }).getByRole("button")).toHaveText(["Opus 5.5⌃⌘1", "Haiku 5.5⌃⌘2"])
  await popover.getByRole("button", { name: "High", exact: true }).click()
  await expect(popover).toHaveCount(0)
  await expect(button).toHaveAccessibleName("Model and effort: Opus 5.5, High")

  // kept: the page opened again says the same (the panel stays open across a reload: App.tsx keeps that)
  await page.reload()
  await expect(panel).toBeVisible()
  await expect(button).toHaveAccessibleName("Model and effort: Opus 5.5, High")

  // a Claude Code run for the conversation offers the same
  await composer.fill("첫 장을 읽어 줘.")
  await composer.press("Enter")
  await expect(panel.locator("[data-item=text]")).toHaveCount(1)
  await button.click()
  await expect(popover.getByRole("group", { name: "Model" }).getByRole("button")).toHaveText(["Opus 5.5⌃⌘1", "Haiku 5.5⌃⌘2"])

  // Max, then a model that cannot run at it: the server brings the effort to the nearest it can, and the button says so
  await popover.getByRole("button", { name: "Max", exact: true }).click()
  await expect(button).toHaveAccessibleName("Model and effort: Opus 5.5, Max")
  await button.click()
  await popover.getByRole("button", { name: "Haiku 5.5" }).click()
  await expect(button).toHaveAccessibleName("Model and effort: Haiku 5.5, High")
  await expect(popover.getByRole("group", { name: "Effort" }).getByRole("button")).toHaveText(["Low", "Med", "High"])
  await page.keyboard.press("Escape")

  // the keys, while writing: ⌃⌘1 the first model offered, ⇧⌘/ the next effort it can run at, round after its highest
  await composer.click()
  await page.keyboard.press("Control+Meta+1")
  await expect(button).toHaveAccessibleName("Model and effort: Opus 5.5, High")
  await page.keyboard.press("Meta+Shift+Slash")
  await expect(button).toHaveAccessibleName("Model and effort: Opus 5.5, Extra high")
  await page.keyboard.press("Control+Meta+2")
  await expect(button).toHaveAccessibleName("Model and effort: Haiku 5.5, High")
  await page.keyboard.press("Meta+Shift+Slash")
  await expect(button).toHaveAccessibleName("Model and effort: Haiku 5.5, Low")
  // a model there is not is nothing; and nothing was typed
  await page.keyboard.press("Control+Meta+9")
  await expect(button).toHaveAccessibleName("Model and effort: Haiku 5.5, Low")
  await expect(composer).toHaveValue("")
})
