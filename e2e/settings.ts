// The settings dialog, as the browser tests open it.
import type { Page } from "@playwright/test"

import { expect } from "./server.ts"

/** Open the settings with ⌘, once the window is drawn: before then no key of the window's is heard. */
export async function openSettings(page: Page) {
  await expect(page.locator("header [data-slot=breadcrumb-page]")).toBeVisible()
  await page.keyboard.press("ControlOrMeta+Comma")
  await expect(page.locator("[data-settings]")).toBeVisible()
}

/** The theme the open settings' Appearance shows. */
export const themeShown = (page: Page) => page.locator("[data-theme-choice]").getByRole("combobox", { name: "Theme" })

/** Choose a theme in the open settings' Appearance. */
export async function chooseTheme(page: Page, name: "System" | "Light" | "Dark") {
  await themeShown(page).click()
  await page.getByRole("option", { name }).click()
}
