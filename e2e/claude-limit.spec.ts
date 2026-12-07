// The plan's limit as it nears: Claude Code says it once, as it changes, and the panel keeps saying it until it is
// closed. Not recorded (a limit cannot be asked for): the recording is talk's, with a line added by hand to each turn as
// the SDK's types say (0.3.332) — the week at 30%, then at 50% (fixtures/limit.made.jsonl). How it is folded and said
// is tested in fold.test.ts and limits.test.ts.
import { openPanel } from "./claude-writes.ts"
import { expect, test } from "./server.ts"

test.use({ recording: "limit.made" })

test("a limit nearing is said above the place to write until it is closed; a new one is said again", async ({ page, door }) => {
  const { panel, composer } = await openPanel(page, door)
  const notice = panel.locator("[data-limit]")
  await composer.fill("첫 장을 읽어 줘.")
  await composer.press("Enter")
  await expect(notice).toContainText("30% of your weekly limit used")

  await notice.getByRole("button", { name: "Dismiss" }).click()
  await expect(notice).toHaveCount(0)
  await expect(composer).toBeVisible()

  await composer.fill("고마워.")
  await composer.press("Enter")
  await expect(notice).toContainText("50% of your weekly limit used")
})
