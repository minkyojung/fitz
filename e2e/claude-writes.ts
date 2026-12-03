// What the browser tests of Claude's writes share. A recording answers in place of Claude Code, on the invented book
// it was recorded on.
import { readFileSync } from "node:fs"
import { join } from "node:path"

import type { Page } from "@playwright/test"

import { expect } from "./server.ts"

/** What Claude asked to write in a recording, with each tool, in order. */
const asked = <Input>(name: string, tool: string): Input[] =>
  readFileSync(join(import.meta.dirname, `../server/agent/fixtures/${name}.jsonl`), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line))
    .filter((m) => m.type === "assistant").flatMap((m) => m.message.content).filter((b: { type: string; name?: string }) => b.type === "tool_use" && b.name === `mcp__fitz__${tool}`).map((b: { input: Input }) => b.input)
/** The translations Claude asked to write in a recording, in order. */
export const written = (name: string) => asked<{ id: number; text: string }>(name, "set_translation")
/** The changes of words Claude asked to make in a recording, in order. */
export const edited = (name: string) => asked<{ id: number; quote: string; replacement: string }>(name, "edit_translation")

export async function openPanel(page: Page, door: string) {
  await page.goto(door)
  await expect(page.locator("[data-chapter-id]").first()).toBeVisible()
  await page.getByRole("button", { name: "Claude" }).click()
  const panel = page.locator("[data-claude]")
  await expect(panel).toBeVisible()
  return { panel, composer: panel.getByRole("textbox", { name: "Message Claude" }), ask: panel.locator("[data-ask]") }
}
/** A paragraph's translation, as the chapter shows it. */
export const target = (page: Page, id: number) => page.locator(`[data-segment-id="${id}"] [data-side=target]`)
