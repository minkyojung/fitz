// What a new conversation starts with (docs/settings.md §2.2): the model and effort chosen last, or — set in the
// settings — always the same. A recording answers in place of Claude Code; the models it offers are the stand-in's
// (Opus 5.5 at every effort, Haiku 5.5 up to high). The rule itself is tested in server/agent/models.test.ts and
// host.test.ts; here, that the page and the server keep to it.
import type { Locator, Page } from "@playwright/test"

import { openPanel } from "./claude-writes.ts"
import { expect, test } from "./server.ts"
import { openSettings } from "./settings.ts"

test.use({ recording: "talk" })

/** Say something in the conversation, so that a new one can be begun, and begin it. */
async function newConversation(panel: Locator) {
  const composer = panel.getByRole("textbox", { name: "Message Claude" })
  await composer.fill("첫 장을 읽어 줘.")
  await composer.press("Enter")
  await expect(panel.locator("[data-item=text]")).toHaveCount(1)
  await expect(panel.getByRole("button", { name: "Stop" })).toHaveCount(0)
  await panel.getByRole("button", { name: "New conversation" }).click()
  await expect(panel.locator("[data-item]")).toHaveCount(0)
}

/** The settings' Agents section, opened. */
async function agents(page: Page) {
  await openSettings(page)
  const settings = page.locator("[data-settings]")
  await settings.locator("[data-settings-section=agents] button").click()
  return settings.locator("[data-new-conversation]")
}

test("a new conversation starts with the model chosen last, as the settings say", async ({ page, door }) => {
  const { panel } = await openPanel(page, door)
  const button = panel.getByRole("button", { name: /^Model and effort/ })
  await expect(button).toHaveAccessibleName("Model and effort: Opus 5.5, Medium")

  // nothing chosen yet: the default, said to be so — and how Claude Code is signed in
  let section = await agents(page)
  await expect(page.locator("[data-account-status]")).toHaveText("Signed in with your Claude account")
  await expect(page.locator("[data-account]").getByRole("button", { name: "Sign in" })).toHaveCount(0)
  await expect(section.getByRole("combobox", { name: "New conversations start with" })).toHaveText("Model chosen last")
  await expect(section.locator("[data-last-choice]")).toHaveText("Opus 5.5 · Medium, the default")
  await page.keyboard.press("Escape")

  // chosen in the conversation: the next new one starts with it, and the settings say which it is
  await button.click()
  await page.locator("[data-slot=popover-content]").getByRole("button", { name: "Haiku 5.5" }).click()
  await page.keyboard.press("Escape")
  await expect(button).toHaveAccessibleName("Model and effort: Haiku 5.5, Medium")
  await newConversation(panel)
  await expect(button).toHaveAccessibleName("Model and effort: Haiku 5.5, Medium")
  section = await agents(page)
  await expect(section.locator("[data-last-choice]")).toHaveText("Haiku 5.5 · Medium")
})

test("set in the settings, every new conversation starts with the same, whatever is chosen since", async ({ page, door, api }) => {
  const { panel } = await openPanel(page, door)
  const button = panel.getByRole("button", { name: /^Model and effort/ })
  const section = await agents(page)
  const model = section.getByRole("combobox", { name: "Model" })
  const effort = section.getByRole("combobox", { name: "Effort" })
  await expect(model).toHaveCount(0)

  // always the same: begun as the one it would be, then Opus 5.5 at Max
  await section.getByRole("combobox", { name: "New conversations start with" }).click()
  await page.getByRole("option", { name: "Always the same" }).click()
  await expect(model).toBeVisible()
  await expect(model).toHaveText("Opus 5.5")
  await effort.click()
  await page.getByRole("option", { name: "Max" }).click()
  await expect(effort).toHaveText("Max")
  // a model that cannot run at it: the effort is the nearest it can
  await model.click()
  await page.getByRole("option", { name: "Haiku 5.5" }).click()
  await expect(effort).toHaveText("High")
  // the efforts it cannot run at are there, and cannot be chosen; Escape closes the list, not the settings
  await effort.click()
  for (const name of ["Extra high", "Max"]) await expect(page.getByRole("option", { name })).toHaveAttribute("aria-disabled", "true")
  await page.keyboard.press("Escape")
  await expect(page.getByRole("option")).toHaveCount(0)
  await expect(page.locator("[data-settings]")).toBeVisible()
  await expect.poll(async () => (await api("getSettings", {})).body.newConversationChoice).toEqual({ model: "claude-haiku-5-5", effort: "high" })
  await page.keyboard.press("Escape")

  // chosen otherwise in this conversation, the next still starts with the one set
  await button.click()
  await page.locator("[data-slot=popover-content]").getByRole("button", { name: "Low", exact: true }).click()
  await expect(button).toHaveAccessibleName("Model and effort: Opus 5.5, Low")
  await newConversation(panel)
  await expect(button).toHaveAccessibleName("Model and effort: Haiku 5.5, High")

  // back to the one chosen last: it is not set any more
  const again = await agents(page)
  await again.getByRole("combobox", { name: "New conversations start with" }).click()
  await page.getByRole("option", { name: "Model chosen last" }).click()
  await expect.poll(async () => (await api("getSettings", {})).body.newConversationChoice).toBeNull()
})

test("a model set that is no longer offered is said so, with what new conversations start with instead", async ({ page, door, api }) => {
  await api("saveSettings", { newConversationChoice: { model: "claude-opus-4-1", effort: "high" } })
  await page.goto(door)
  const section = await agents(page)
  await expect(section.getByRole("combobox", { name: "New conversations start with" })).toHaveText("Always the same")
  await expect(section.locator("[data-choice-gone]")).toHaveText("Opus 4.1 is no longer offered. New ones start with Opus 5.5 · Medium")
})
