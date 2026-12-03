// Claude writes notes: an author's translated, a translator's added at words of a translation. Each card shows what it
// would write; allowed, the paragraph's list of notes has it at once, and its turn takes both back.
import { FIXTURE_NOTE } from "../server/agent/fixture-book.ts"
import { openPanel, target } from "./claude-writes.ts"
import { expect, test } from "./server.ts"

test.use({ recording: "note", inventedBook: true })

test("an author's note translated and a translator's note added: shown, allowed, listed under the paragraph, and taken back from their turn", async ({ page, door, sql }) => {
  const notes = () => sql.prepare("SELECT id, kind, tgt_exact quote, body_target body FROM note WHERE segment_id = 2 ORDER BY id").all().map((r) => ({ ...r }))
  const before = notes()
  const { panel, composer, ask } = await openPanel(page, door)
  await composer.fill("¶2의 저자 주를 옮기고, '등불'에 역주를 달아 줘.")
  await composer.press("Enter")

  await expect(ask).toHaveCount(1)
  await expect(ask).toContainText("Translate the author's note on ¶2?")
  await expect(ask.locator("[data-source]")).toHaveText(FIXTURE_NOTE.body)
  await ask.getByRole("button", { name: "Allow", exact: true }).click()

  await expect(ask).toContainText("Add a translator's note to ¶2?")
  await expect(ask).toContainText("At “등불”.")
  await ask.getByRole("button", { name: "Allow", exact: true }).click()
  await expect(ask).toHaveCount(0)
  await expect(panel.getByRole("button", { name: "Stop" })).toHaveCount(0)

  // under the paragraph: the author's note with its translation, the translator's note at its words
  const list = page.locator('[data-segment-id="2"] [data-notes]')
  await expect(list.locator(`[data-note-id="${FIXTURE_NOTE.id}"] textarea`)).toHaveValue("부두의 등불은 1912년까지 가스등으로 켜졌다.")
  await expect(list.locator("[data-note-id]")).toHaveCount(2)
  await expect(target(page, 2).locator("[data-note-mark]")).not.toHaveCount(0)

  await panel.getByRole("button", { name: "Undo from here" }).click()
  await expect(list.locator("[data-note-id]")).toHaveCount(1)
  await expect.poll(notes).toEqual(before)
  await expect(panel.locator("[data-item=tool][data-undone]")).toHaveCount(2)
})
