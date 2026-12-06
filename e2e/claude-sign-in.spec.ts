// Claude Code's sign-in, in the panel and the settings: signed out, it says so and offers Claude Code's own sign-in, and nothing can be
// sent until it is signed in; a turn that ended for want of one says so, not as Claude's words. A stand-in answers for
// the sign-in (signing in makes it so, and opens nothing); the recording nologin, for Claude Code signed in to nothing.
import { expect, test } from "./server.ts"
import { openSettings } from "./settings.ts"

test.use({ recording: "nologin", claudeSignedIn: false })

async function openPanel(page: import("@playwright/test").Page, door: string) {
  await page.goto(door)
  await expect(page.locator("[data-chapter-id]").first()).toBeVisible()
  await page.getByRole("button", { name: "Claude" }).click()
  const panel = page.locator("[data-claude]")
  await expect(panel).toBeVisible()
  return { panel, composer: panel.getByRole("textbox", { name: "Message Claude" }), card: panel.locator("[data-sign-in]") }
}

test("signed out, the panel and the settings say so and offer the sign-in, and nothing can be sent; signed in, it can", async ({ page, door }) => {
  const { panel, composer, card } = await openPanel(page, door)
  await expect(card).toContainText("Claude is not signed in")
  await expect(composer).toBeDisabled()
  await expect(panel.getByRole("button", { name: "Send" })).toBeDisabled()

  // the settings' Agents say the same, and offer the same sign-in
  await openSettings(page)
  await page.locator("[data-settings-section=agents] button").click()
  const account = page.locator("[data-account]")
  const status = account.locator("[data-account-status]")
  await expect(status).toHaveText("Claude Code is not signed in.")
  await account.getByRole("button", { name: "Sign in" }).click()
  await expect(status).toHaveText("Sign in in the Terminal window that opened, then come back here.")
  await page.keyboard.press("Escape")

  await card.getByRole("button", { name: "Sign in" }).click()
  await expect(card).toContainText("Terminal")
  // back from Terminal: the window has the focus again, and the sign-in is asked after
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await expect(card).toHaveCount(0)
  await expect(composer).toBeEnabled()

  // and the settings say how it is signed in, offering no sign-in
  await openSettings(page)
  await page.locator("[data-settings-section=agents] button").click()
  await expect(status).toHaveText("Signed in with your Claude account.")
  await expect(account.getByRole("button", { name: "Sign in" })).toHaveCount(0)
})

test("a turn that ended for want of a sign-in says so — not as Claude's words — and the sign-in is asked after again", async ({ page, door }) => {
  // signed in by the test before (the stand-in stays signed in), Claude Code is signed in to nothing all the same
  const { panel, composer, card } = await openPanel(page, door)
  await expect(composer).toBeEnabled()
  await composer.fill("이 책의 제목이 뭐야?")
  await composer.press("Enter")
  const turn = panel.locator("[data-item=turn]")
  await expect(turn).toContainText("Claude is not signed in")
  await expect(panel.locator("[data-item=text]")).toHaveCount(0)
  await expect(panel).not.toContainText("Not logged in")
  await expect(card).toHaveCount(0)
})
