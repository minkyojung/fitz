// The settings dialog (docs/settings.md §1): opened from the sidebar or with ⌘,, on its first section; its sections
// chosen down its side; closed with Escape. While it is open, the window's own keys do nothing behind it.
import { expect, test } from "./server.ts"
import { openSettings, pressedTheme } from "./settings.ts"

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


test("a theme chosen in the settings is asked of the shell, and is the theme after a reload", async ({ page, door, api }) => {
  await page.goto(door)
  await openSettings(page)
  const choice = page.locator("[data-theme-choice]")
  await expect(pressedTheme(page)).toHaveText("System")

  await choice.getByRole("button", { name: "Dark" }).click()
  await expect(pressedTheme(page)).toHaveText("Dark")
  await expect.poll(async () => (await api("getTheme", {})).body).toBe("dark")

  await page.reload()
  await openSettings(page)
  await expect(pressedTheme(page)).toHaveText("Dark")
})

test("a theme chosen in the menu shows in the settings while they are open", async ({ page, door, shellSays }) => {
  await page.goto(door)
  await openSettings(page)
  await expect(pressedTheme(page)).toHaveText("System")
  shellSays("light")
  await expect(pressedTheme(page)).toHaveText("Light")
})

test("the keys are listed by where they work, each with its keys", async ({ page, door }) => {
  await page.goto(door)
  await openSettings(page)
  await page.locator("[data-settings-section=shortcuts] button").click()
  await expect(page.locator("[data-shortcut-group]")).toHaveCount(4)
  for (const group of ["Window", "Review", "Editing a paragraph", "Claude"]) await expect(page.locator(`[data-shortcut-group="${group}"]`)).toBeVisible()
  const settings = page.locator("[data-shortcut]").filter({ hasText: "Settings" })
  await expect(settings.locator("[data-slot=kbd]")).toHaveText(["⌘", ","])
  // the last group is there too, the list scrolled to it
  const model = page.locator("[data-shortcut]").filter({ hasText: "Choose a model" })
  await model.scrollIntoViewIfNeeded()
  await expect(model.locator("[data-slot=kbd]")).toHaveText(["⌃", "⌘", "1–9"])
})

test("About says which fitz and which Claude Code, and where the book is kept, each place shown in Finder by the shell", async ({ page, door, shellAsked }) => {
  await page.goto(door)
  await openSettings(page)
  await page.locator("[data-settings-section=about] button").click()
  const about = page.locator("[data-about]")
  await expect(about.locator("[data-version]")).toHaveText(/^\d+\.\d+\.\d+$/)
  await expect(about.locator("[data-claude-code]")).toHaveText(/^\d+\.\d+\.\d+$/)
  await expect(about.locator("[data-place=book]")).toContainText("book.db")
  await expect(about.locator("[data-place=backups]")).toContainText("backups")
  // no log is named here: the browser tests' shell gives none
  await expect(about.locator("[data-place=logs]")).toHaveCount(0)
  const before = shellAsked.length
  await about.locator("[data-place=book]").getByRole("button", { name: "Show in Finder" }).click()
  await about.locator("[data-place=backups]").getByRole("button", { name: "Show in Finder" }).click()
  await expect.poll(() => shellAsked.slice(before)).toEqual([{ reveal: "book" }, { reveal: "backups" }])
})
