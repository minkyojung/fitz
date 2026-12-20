// How much is used, from beside the place to write: the card asks the server when it opens, and its Compact sends
// Claude Code's own /compact. A recording answers in place of Claude Code; what it says of how much is used is the
// stand-in's (server/agent/stub-session.ts). How the card writes the figures is tested in usage-format.test.ts.
import { openPanel } from "./claude-writes.ts"
import { expect, test } from "./server.ts"

test.use({ recording: "talk" })

test("the usage card says what the server answers, and its Compact sends to Claude", async ({ page, door }) => {
  const { panel, composer } = await openPanel(page, door)
  const card = page.locator("[data-slot=popover-content]")
  const opener = panel.getByRole("button", { name: "Context and plan usage" })

  // before anything is said: no Claude Code runs, nothing to compact
  await opener.click()
  await expect(card).toContainText("send it a message")
  await expect(card.getByRole("button", { name: "Compact the conversation" })).toBeDisabled()
  await page.keyboard.press("Escape")

  await composer.fill("첫 장을 읽고 ¶3이 무슨 내용인지 말해 줘.")
  await composer.press("Enter")
  await expect(panel.getByRole("button", { name: "Stop" })).toHaveCount(0)
  await expect(panel.locator("[data-item=text]")).toHaveCount(1)

  // the button's gauge: how full the context is, asked after the turn without the card opened — and the words on hover
  // the same number, written to a tenth (the stand-in: 35246 of 1000000)
  await expect(opener).toHaveAttribute("data-usage-gauge", "3.5246")
  await expect(opener).toHaveAttribute("title", /context 3\.5% · current week \(all models\) 28%/)

  // while its Claude Code runs: the context and the plan's limits, as the stand-in says them
  await opener.click()
  await expect(card.getByRole("region", { name: "Context" })).toContainText("35.2k / 1000k")
  await expect(card.getByRole("region", { name: "Plan usage" })).toContainText("Current week (all models)")
  await expect(card.getByRole("region", { name: "Plan usage" })).toContainText("28%")

  // Compact closes the card and goes to Claude Code (the stand-in answers anything sent with its recording's next turn:
  // that the turn comes is that it was sent; what Claude Code makes of /compact is fold.test.ts's, on compact.jsonl)
  await card.getByRole("button", { name: "Compact the conversation" }).click()
  await expect(card).toHaveCount(0)
  await expect(panel.locator("[data-item=user]")).toHaveCount(2)
})
