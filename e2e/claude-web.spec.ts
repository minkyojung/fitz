// Claude searches the web and reads a page, unasked: each is a line in the conversation that says what it looked for
// and where (docs/assistant.md §14). With a recording that answers in Claude Code's place.
import { openPanel } from "./claude-writes.ts"
import { expect, test } from "./server.ts"

test.use({ recording: "web", inventedBook: true })

test("a search of the web and a page read are each a line, saying what and where; nobody is asked", async ({ page, door }) => {
  const { panel, composer, ask } = await openPanel(page, door)
  await composer.fill("웹에서 찾아 줘.")
  await composer.press("Enter")
  await expect(panel.locator("[data-item=tool][data-tool=WebSearch]")).toContainText("Searched the web for “Arthur Conan Doyle Wikipedia”")
  await expect(panel.locator("[data-item=tool][data-tool=WebFetch]")).toContainText("Read en.wikipedia.org")
  await expect(panel.getByText("1859년, 스코틀랜드 에든버러 출생.")).toBeVisible()
  await expect(ask).toHaveCount(0)
})
