// What Claude is doing, said on the panel's button while the panel is closed. A recording answers in place of Claude
// Code; it asks to write, and waits for the answer for as long as it is not given.
import { openPanel } from "./claude-writes.ts"
import { expect, test } from "./server.ts"

test.use({ recording: "write", inventedBook: true })

test("closed, the panel's button says Claude waits for an answer, after a reload too; open, it says nothing", async ({ page, door }) => {
  const { panel, composer, ask } = await openPanel(page, door)
  const button = page.getByRole("button", { name: "Claude", exact: true })
  const mark = button.locator("[data-panel-status]")
  // open, the conversation's head says it: the button says nothing
  await expect(mark).toHaveCount(0)
  await composer.fill("¶3을 옮겨서 넣어 줘.")
  await composer.press("Enter")
  await expect(ask).toHaveCount(1)
  await expect(mark).toHaveCount(0)

  await button.click()
  await expect(panel).toHaveCount(0)
  await expect(mark).toHaveAttribute("data-panel-status", "waiting")
  await expect(button).toHaveAttribute("title", "Claude is waiting for your answer")
  // the window loaded again, the panel still closed: looked at afresh
  await page.reload()
  await expect(page.locator("[data-chapter-id]").first()).toBeVisible()
  await expect(panel).toHaveCount(0)
  await expect(mark).toHaveAttribute("data-panel-status", "waiting")

  // answered, Claude goes on and ends: nothing to say, closed or open
  await button.click()
  await expect(mark).toHaveCount(0)
  await ask.getByRole("button", { name: "Allow", exact: true }).click()
  await expect(panel.getByRole("button", { name: "Stop" })).toHaveCount(0)
  await button.click()
  await expect(panel).toHaveCount(0)
  await expect(button).toHaveAttribute("title", "Claude")
  await expect(mark).toHaveCount(0)
})

test("a conversation the server does not have yet is not looked at: opened, the panel says no error", async ({ page, door }) => {
  const sent: string[] = []
  page.on("websocket", (ws) => ws.on("framesent", (frame) => sent.push(JSON.parse(String(frame.payload)).type)))
  // the panel opened for the first time: this window's conversation begins with it, and nothing asked of it before
  const { panel } = await openPanel(page, door)
  await expect.poll(() => sent).toContain("start")
  expect(sent.slice(0, sent.indexOf("start"))).not.toContain("open")
  await expect(panel.getByText("Ask about a paragraph, a phrase, or the book.")).toBeVisible()
  await expect(panel.getByRole("alert")).toHaveCount(0)
  // closed, it is looked at now that the server has it
  await page.getByRole("button", { name: "Claude", exact: true }).click()
  await expect.poll(() => sent).toContain("open")
})
