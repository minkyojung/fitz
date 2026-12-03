// Claude sets a glossary term's agreed form: the card shows the forms as they are and as they would be; allowed, the
// glossary has it at once, and it is taken back from its turn on.
import { openPanel } from "./claude-writes.ts"
import { expect, test } from "./server.ts"

test.use({ recording: "term", inventedBook: true })

test("the card shows the term's forms before and after; allowed, the glossary has the new one, and Undo from here takes it back", async ({ page, door, sql }) => {
  const agreed = () => sql.prepare("SELECT translation FROM glossary WHERE term = 'inspector'").get()?.translation
  const { panel, composer, ask } = await openPanel(page, door)
  await composer.fill("용어집에서 inspector의 확정 표기를 '감독관'으로 바꿔 줘.")
  await composer.press("Enter")
  await expect(ask).toHaveCount(1)
  await expect(ask).toContainText("Set the glossary's form for “inspector”?")
  await expect(ask).toHaveAttribute("aria-label", "Claude asks to set the glossary's “inspector”")
  const diff = ask.locator("[data-diff]")
  await expect(diff.locator("del")).toHaveText(["감찰관"])
  await expect(diff.locator("ins")).toHaveText(["감독관"])
  expect(agreed()).toBe("감찰관")

  await ask.getByRole("button", { name: "Allow", exact: true }).click()
  await expect(ask).toHaveCount(0)
  await expect.poll(agreed).toBe("감독관")
  await expect(panel.locator("[data-item=tool][data-status=done]").filter({ hasText: "set_glossary_term" })).toHaveCount(1)
  await expect(panel.getByRole("button", { name: "Stop" })).toHaveCount(0)

  await panel.getByRole("button", { name: "Undo from here" }).click()
  await expect.poll(agreed).toBe("감찰관")
  await expect(panel.locator("[data-item=tool][data-undone]")).toHaveCount(1)
})
