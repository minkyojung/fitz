// A write of Claude's that the translator declines, or that is still being asked about when the turn is stopped.
import { openPanel, written } from "./claude-writes.ts"
import { expect, test } from "./server.ts"

test.use({ recording: "refuse", inventedBook: true })
const [fifth] = written("refuse")

test("declined, nothing is written and Claude says so; a turn stopped while it asks withdraws the question; what Claude proposed is kept, turned down or waiting", async ({ page, door, sql }) => {
  const { panel, composer, ask } = await openPanel(page, door)
  await composer.fill("¶5를 옮겨서 넣어 줘.")
  await composer.press("Enter")
  await expect(ask.locator("[data-diff]")).toHaveText(fifth!.text)
  await ask.getByRole("button", { name: "Deny" }).click()
  await expect(ask).toHaveCount(0)
  await expect(panel.locator("[data-item=tool][data-status=error]")).toHaveCount(1)
  await expect(panel.getByRole("button", { name: "Stop" })).toHaveCount(0)
  await expect(panel.getByRole("button", { name: "Undo changes" })).toHaveCount(0)

  // asked again, and stopped instead of answered
  await composer.fill("다시 넣어 줘.")
  await composer.press("Enter")
  await expect(ask).toHaveCount(1)
  await panel.getByRole("button", { name: "Stop" }).click()
  await expect(ask).toHaveCount(0)
  expect(sql.prepare("SELECT target_text FROM segment WHERE id = 5").get()?.target_text).toBe(null)
  expect(sql.prepare("SELECT count(*) n FROM ops WHERE name NOT IN ('propose', 'rejectProposal')").get()?.n).toBe(0)
  expect(sql.prepare("SELECT segment_id, state FROM proposal ORDER BY id").all().map((r) => ({ ...r }))).toEqual([{ segment_id: 5, state: "canceled" }, { segment_id: 5, state: "open" }])
})
