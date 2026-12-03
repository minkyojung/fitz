// A translation sent back that Claude left as it was, and said why: what is left is the translator's to see and decide.
import { openPanel, written } from "./claude-writes.ts"
import { expect, test } from "./server.ts"

test.use({ recording: "leave", inventedBook: true })
const [first] = written("leave")

test("what is left wrong is said under the turn, in the open: which paragraph, which term, the agreed form", async ({ page, door, sql }) => {
  const { panel, composer, ask } = await openPanel(page, door)
  const verdict = panel.locator("[data-verdict]")
  await composer.fill("¶5를 옮겨서 넣어 줘.")
  await composer.press("Enter")
  await expect(ask).toHaveCount(1)
  await expect(verdict).toHaveCount(0)
  await ask.getByRole("button", { name: "Allow", exact: true }).click()
  await expect(panel.getByRole("button", { name: "Stop" })).toHaveCount(0)
  await expect(verdict).toHaveAttribute("data-verdict", "left")
  await expect(verdict.getByRole("listitem")).toHaveText(["¶5: “inspector” is 감찰관 in the glossary"])
  await expect(verdict, "it comes after the turn's end, and is brought into view").toBeInViewport({ ratio: 1 })
  await expect(ask, "it is not asked about again").toHaveCount(0)
  expect(sql.prepare("SELECT target_text FROM segment WHERE id = 5").get()?.target_text).toBe(first!.text)
  // what Claude says of it is there to read, above
  await expect(panel.locator("[data-item=text]").last()).toContainText("조사원")

  // what could not be checked says so, and why, and is not shown as checked — here with other verdicts put in the place
  // of this one, on the server's word as it comes
  let checks: unknown
  await page.routeWebSocket(/\/live$/, (ws) => {
    const server = ws.connectToServer()
    server.onMessage((data) => {
      const message = JSON.parse(String(data))
      if (message.type === "snapshot") for (const item of message.state.items) if (item.type === "turn" && item.checks) item.checks = checks
      ws.send(JSON.stringify(message))
    })
  })
  const term = { segmentId: 5, kind: "term", term: "inspector", forms: ["감찰관"] }
  for (const [put, kind, text] of [
    [{ checked: [3, 5], rounds: [], error: "could not check: the glossary is broken" }, "unchecked", "¶3, ¶5 not checked: could not check: the glossary is broken"],
    // found wrong, sent back, and never looked at again: neither passed nor left
    [{ checked: [5], rounds: [[term]], error: "the turn ended before it could be checked" }, "unchecked", "¶5 not checked: the turn ended before it could be checked"],
    [{ checked: [], rounds: [], error: "the verdict kept for this turn could not be read" }, "unchecked", "Not checked: the verdict kept for this turn could not be read"],
    [{ checked: [2, 5], rounds: [[{ segmentId: 2, kind: "note", noteId: 7, noteKind: "author", quote: "부두" }, term]] }, "left", "¶2: the words an author’s note is placed at, “부두”, are gone¶5: “inspector” is 감찰관 in the glossary"],
    [{ checked: [1, 2, 3, 4], rounds: [[term], [term], []] }, "passed", "Checked 4 paragraphs · sent back twice"],
  ] as const) {
    checks = put
    await page.reload()
    await expect(verdict).toHaveText(text)
    await expect(verdict).toHaveAttribute("data-verdict", kind)
  }
})
