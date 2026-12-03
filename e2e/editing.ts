// What the tests do with the page's editors, where doing it as a person would is not enough.
import { expect, type Page } from "@playwright/test"

/** Leave the editor that Tab or ⌘Enter went on to. It opens at once but takes the keys a frame later: Escape pressed
 *  before then goes elsewhere, and the editor, focused after it, keeps the keys that follow (⌘Z among them). */
export async function leaveEditor(page: Page): Promise<void> {
  const editor = page.locator("[contenteditable=true]")
  await expect(editor).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(editor).toHaveCount(0)
}
