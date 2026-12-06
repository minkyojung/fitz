// The settings dialog (docs/settings.md §1): opened from the sidebar or with ⌘,, on its first section; its sections
// chosen down its side; closed with Escape. While it is open, the window's own keys do nothing behind it.
import { expect, test } from "./server.ts"

test("the settings open from the sidebar on their first section, show another section, and close with Escape", async ({ page, door }) => {
  await page.goto(door)
  const settings = page.locator("[data-settings]")
  await expect(settings).toHaveCount(0)

  await page.locator("[data-slot=sidebar-footer]").getByRole("button", { name: "Settings" }).click()
  await expect(settings).toBeVisible()
  await expect(settings.locator("[data-settings-section=appearance] button")).toHaveAttribute("aria-current", "true")
  await expect(settings.locator("[data-slot=breadcrumb-page]")).toHaveText("Appearance")

  await settings.locator("[data-settings-section=agents] button").click()
  await expect(settings.locator("[data-settings-section=agents] button")).toHaveAttribute("aria-current", "true")
  await expect(settings.locator("[data-settings-section=appearance] button")).not.toHaveAttribute("aria-current", "true")
  await expect(settings.locator("[data-slot=breadcrumb-page]")).toHaveText("Agents")

  await page.keyboard.press("Escape")
  await expect(settings).toHaveCount(0)

  // opened again, it is on its first section again
  await page.keyboard.press("ControlOrMeta+Comma")
  await expect(settings).toBeVisible()
  await expect(settings.locator("[data-slot=breadcrumb-page]")).toHaveText("Appearance")
})

test("while the settings are open, the window's keys change nothing behind them", async ({ page, door }) => {
  await page.goto(door)
  const settings = page.locator("[data-settings]")
  const sidebar = page.locator("[data-slot=sidebar][data-state]")
  await expect(sidebar).toHaveAttribute("data-state", "expanded")

  await page.keyboard.press("ControlOrMeta+Comma")
  await expect(settings).toBeVisible()
  // ⌘L would open Claude's panel, ⌘B fold the sidebar
  await page.keyboard.press("ControlOrMeta+l")
  await page.keyboard.press("ControlOrMeta+b")
  await expect(settings).toBeVisible()
  await expect(page.locator("[data-claude]")).toHaveCount(0)
  await expect(sidebar).toHaveAttribute("data-state", "expanded")

  // closed, the same keys do what they do
  await page.keyboard.press("Escape")
  await expect(settings).toHaveCount(0)
  await page.keyboard.press("ControlOrMeta+l")
  await expect(page.locator("[data-claude]")).toHaveCount(1)
})
