// Claude Code's sign-in in the settings' Agents section (docs/settings.md §1): signed out, it says so and offers
// Claude Code's own sign-in; back from it, signed in. A stand-in answers for the sign-in (signing in makes it so, and
// opens nothing). Signed in, the section says how: tested in settings-agents.spec.ts.
import { expect, test } from "./server.ts"
import { openSettings } from "./settings.ts"

test.use({ recording: "nologin", claudeSignedIn: false })

test("signed out, the settings say so and offer the sign-in; back from it, signed in", async ({ page, door }) => {
  await page.goto(door)
  await openSettings(page)
  await page.locator("[data-settings-section=agents] button").click()
  const account = page.locator("[data-account]")
  const status = account.locator("[data-account-status]")
  await expect(status).toHaveText("Claude Code is not signed in.")
  await account.getByRole("button", { name: "Sign in" }).click()
  await expect(status).toHaveText("Sign in in the Terminal window that opened, then come back here.")
  // back from Terminal: the window has the focus again, and the sign-in is asked after
  await page.evaluate(() => window.dispatchEvent(new Event("focus")))
  await expect(status).toHaveText("Signed in with your Claude account.")
  await expect(account.getByRole("button", { name: "Sign in" })).toHaveCount(0)
})
