// The translator's principles in the settings (docs/settings.md §2.3): the app's own until the book keeps others,
// saved with Save or ⌘↩, what is written and not saved kept across a reload, and the app's own put back. That a new
// conversation is begun with what is saved is tested in server/agent/host.test.ts.
import type { Page } from "@playwright/test"

import { expect, test } from "./server.ts"
import { openSettings } from "./settings.ts"

/** The settings' Translation section, opened: the principles' field. */
async function principles(page: Page) {
  await openSettings(page)
  await page.locator("[data-settings-section=translation] button").click()
  const section = page.locator("[data-principles]")
  return { section, field: section.getByRole("textbox", { name: "Translation principles" }), unsaved: section.locator("[data-principles-unsaved]") }
}

test.beforeEach(async ({ api }) => {
  // the book is the worker's, test after test: none kept
  expect((await api("setPrinciples", { text: null })).status).toBe(200)
})

test("the principles are the app's own until others are saved; saved, they are the book's after a reload, and the app's own can be put back", async ({ page, door, api }) => {
  const { standard } = (await api("getPrinciples", {})).body as { standard: string }
  await page.goto(door)
  let { section, field, unsaved } = await principles(page)
  await expect(field).toHaveValue(standard)
  await expect(unsaved).toHaveCount(0)
  await expect(section.getByRole("button", { name: "Save" })).toBeDisabled()
  await expect(section.getByRole("button", { name: "Restore default" })).toBeDisabled()

  await field.fill("1. 존댓말로 옮긴다.")
  await expect(unsaved).toBeVisible()
  await section.getByRole("button", { name: "Save" }).click()
  await expect(page.getByText("Principles saved")).toBeVisible()
  await expect(unsaved).toHaveCount(0)
  expect((await api("getPrinciples", {})).body.text).toBe("1. 존댓말로 옮긴다.")

  await page.reload()
  ;({ section, field, unsaved } = await principles(page))
  await expect(field).toHaveValue("1. 존댓말로 옮긴다.")

  // the app's own written back, and saved with ⌘↩: none kept
  await section.getByRole("button", { name: "Restore default" }).click()
  await expect(field).toHaveValue(standard)
  await expect(unsaved).toBeVisible()
  await field.press("ControlOrMeta+Enter")
  await expect(unsaved).toHaveCount(0)
  await expect.poll(async () => (await api("getPrinciples", {})).body.text).toBeNull()
})

test("principles written and not saved are there after a reload, and go when discarded", async ({ page, door, api }) => {
  const { standard } = (await api("getPrinciples", {})).body as { standard: string }
  await page.goto(door)
  let { section, field, unsaved } = await principles(page)
  await field.fill("1. 쓰다 만 원칙")
  await expect.poll(async () => (await api("getSettings", {})).body.principlesDraft).toBe("1. 쓰다 만 원칙")
  expect((await api("getPrinciples", {})).body.text).toBeNull()

  await page.reload()
  ;({ section, field, unsaved } = await principles(page))
  await expect(field).toHaveValue("1. 쓰다 만 원칙")
  await expect(unsaved).toBeVisible()

  await section.getByRole("button", { name: "Discard" }).click()
  await expect(field).toHaveValue(standard)
  await expect(unsaved).toHaveCount(0)
  await expect.poll(async () => (await api("getSettings", {})).body.principlesDraft).toBeNull()
})
