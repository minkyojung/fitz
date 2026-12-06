// The settings dialog, as the browser tests open it.
import type { Page } from "@playwright/test"

import { expect } from "./server.ts"

/** Open the settings with ⌘, once the window is drawn: before then no key of the window's is heard. */
export async function openSettings(page: Page) {
  await expect(page.locator("header [data-slot=breadcrumb-page]")).toBeVisible()
  await page.keyboard.press("ControlOrMeta+Comma")
  await expect(page.locator("[data-settings]")).toBeVisible()
}

/** The theme pressed in the open settings' Appearance. */
export const pressedTheme = (page: Page) => page.locator("[data-theme-choice] [aria-pressed=true]")
