// The server run with no shell (`pnpm run server`): the window's theme is not its to change (docs/settings.md §2.1).
import { expect, test } from "./server.ts"
import { openSettings, themeShown } from "./settings.ts"

test.use({ shellTheme: null })

test("no theme can be chosen, and the settings say why", async ({ page, door }) => {
  await page.goto(door)
  await openSettings(page)
  const choice = page.locator("[data-theme-choice]")
  await expect(choice.getByText("Set in the fitz app")).toBeVisible()
  await expect(themeShown(page)).toBeDisabled()
})

test("no place can be shown in Finder", async ({ page, door }) => {
  await page.goto(door)
  await openSettings(page)
  await page.locator("[data-settings-section=about] button").click()
  await expect(page.locator("[data-place=book]")).toContainText("book.db")
  await expect(page.getByRole("button", { name: "Show in Finder" })).toHaveCount(0)
})
