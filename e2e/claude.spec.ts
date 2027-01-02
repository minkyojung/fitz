// The conversation with Claude in the browser. A recording answers in place of Claude Code: nothing is spent.
import { readFileSync } from "node:fs"
import { join } from "node:path"

import type { Page } from "@playwright/test"

import { expect, test } from "./server.ts"

test.use({ recording: "talk" })

const recorded = readFileSync(join(import.meta.dirname, "../server/agent/fixtures/talk.jsonl"), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line))
/** The answers Claude gave in the recording, in order: the text of each finished text block. */
const answers: string[] = recorded.filter((m) => m.type === "assistant").flatMap((m) => m.message.content).filter((b: { type: string }) => b.type === "text").map((b: { text: string }) => b.text)

/** The app, with Claude's panel open: a window opens as the last was left (docs/view-state.md), so it may be already. */
async function openPanel(page: Page, door: string) {
  await page.goto(door)
  await expect(page.locator("[data-chapter-id]").first()).toBeVisible()
  const button = page.getByRole("button", { name: "Claude" })
  if ((await button.getAttribute("aria-pressed")) !== "true") await button.click()
  const panel = page.locator("[data-claude]")
  await expect(panel).toBeVisible()
  return { panel, composer: panel.getByRole("textbox", { name: "Message Claude" }), items: panel.locator("[data-item]") }
}

/** A turn's end, and all that follows it, held back on its way to the page until let go: what shows only while Claude
 *  works is seen, not raced — the recording answers in a moment, and a slow machine looks later than that. */
async function holdTurnEnd(page: Page): Promise<() => void> {
  let held: string[] | null = []
  let toPage: ((data: string) => void) | null = null
  await page.routeWebSocket(/\/live/, (ws) => {
    const server = ws.connectToServer()
    toPage = (data) => ws.send(data)
    server.onMessage((data) => {
      const said = String(data)
      const { type, message } = JSON.parse(said)
      // as the page takes it (shared/fold.ts): Claude Code saying it is idle, or the turn's result
      const ends = type === "message" && (message?.type === "result" || (message?.type === "system" && message.subtype === "session_state_changed" && message.state === "idle"))
      if (held && (held.length > 0 || ends)) held.push(said)
      else ws.send(said)
    })
  })
  return () => {
    const all = held ?? []
    held = null
    for (const said of all) toPage?.(said)
  }
}
test("a question is asked and answered: what was said, the tools Claude used, and its answer as it comes", async ({ page, door }) => {
  const letTurnEnd = await holdTurnEnd(page)
  const { panel, composer, items } = await openPanel(page, door)
  await expect(items).toHaveCount(0)
  // the head says which conversation this is and what Claude is doing: nothing said yet, nothing doing
  const status = panel.locator("[role=status][title^=Claude]")
  await expect(panel.getByText("New conversation")).toBeVisible()
  await expect(status).toHaveAttribute("title", "Claude is idle")
  await composer.fill("첫 장을 읽고 ¶3이 무슨 내용인지 말해 줘.")
  await composer.press("Enter")
  await expect(composer).toHaveValue("")
  // named from what was sent (the recording answers its own words)
  await expect(panel.locator("[data-conversation-title]")).toHaveText("첫 장을 읽고 ¶3이 무슨 내용인지 말해 줘.")
  await expect(panel.locator("[data-item=user]")).toHaveText("이 책의 첫 장을 읽고, 세 번째 단락(¶3)이 무슨 내용인지 한 문장으로 말해 줘.")
  // while Claude works there is a way to stop it, and the head says it is at work
  await expect(panel.getByRole("button", { name: "Stop" })).toBeVisible()
  await expect(status).toHaveAttribute("data-conversation-status", "working")
  await expect(panel.locator("[data-item=tool]")).toHaveCount(2)
  await expect(panel.locator("[data-item=tool]").first()).toHaveAttribute("data-tool", "book")
  await expect(panel.locator("[data-item=text]").last()).toHaveText(answers[0]!)
  letTurnEnd()
  await expect(panel.getByRole("button", { name: "Stop" })).toHaveCount(0)
  await expect(panel.locator("[data-live]")).toHaveCount(0)
  await expect(status).toHaveAttribute("title", "Claude is idle")

  // nothing was written: there is nothing to say of it
  await expect(panel.locator("[data-verdict]")).toHaveCount(0)

  // a second question in the same conversation
  await composer.fill("그 단락에서 까다로운 표현 하나만.")
  await composer.press("Enter")
  await expect(panel.locator("[data-item=user]")).toHaveCount(2)
  // this answer is markdown: drawn as such, its bold made bold and its quote a quote, no mark of it left
  const marked = panel.locator("[data-item=text]").last()
  await expect(marked.locator("strong")).toHaveText([...answers[1]!.matchAll(/\*\*(.+?)\*\*/g)].map((bold) => bold[1]!))
  await expect(marked.locator("blockquote")).toHaveText(answers[1]!.split("\n").find((line) => line.startsWith("> "))!.slice(2))
  await expect(marked).not.toContainText("**")
  await expect(panel.getByRole("button", { name: "Stop" })).toHaveCount(0)
  // how long Claude thought, by the recording's own times (fold.test.ts: 2932 and 3634 ms, the same read back from the
  // file); and the same in the page opened again
  await expect(panel.locator("[data-item=thinking]")).toHaveText(["Thought2.9s", "Thought3.6s"])
  await page.reload()
  await expect(panel.locator("[data-item=thinking]")).toHaveText(["Thought2.9s", "Thought3.6s"])
})

test("the conversation scrolls as shadcn's chat does: scrolled up to read, a button takes it back to the end", async ({ page, door }) => {
  await page.setViewportSize({ width: 1280, height: 600 })
  const { panel, composer } = await openPanel(page, door)
  // each turn waited out to its end (its time is said under it): what is sent is shown at once, so neither the
  // message nor the Stop button says the turn has come and gone
  await composer.fill("첫 장을 읽고 ¶3이 무슨 내용인지 말해 줘.")
  await composer.press("Enter")
  await expect(panel.locator("[data-turn-time]")).toHaveCount(1)
  await composer.fill("그 단락에서 까다로운 표현 하나만.")
  await composer.press("Enter")
  await expect(panel.locator("[data-turn-time]")).toHaveCount(2)
  const log = panel.getByRole("region", { name: "Messages" })
  const toEnd = panel.getByRole("button", { name: "Scroll to end" })
  const atEnd = () => log.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop <= 8)
  await expect(toEnd).toHaveAttribute("data-active", "false")
  // scrolled up as a reader does (the wheel: what lets go of following, as a script's scrollTo does not)
  await log.hover()
  await page.mouse.wheel(0, -2000)
  await expect(toEnd).toHaveAttribute("data-active", "true")
  await toEnd.click()
  await expect.poll(atEnd).toBe(true)
  await expect(toEnd).toHaveAttribute("data-active", "false")
})

test("a conversation opened again with what was said in it: as a message sent there is answered, it is never scrolled to its beginning", async ({ page, door }) => {
  await page.setViewportSize({ width: 1280, height: 600 })
  const { panel, composer } = await openPanel(page, door)
  for (const [n, text] of ["첫 장을 읽고 ¶3이 무슨 내용인지 말해 줘.", "그 단락에서 까다로운 표현 하나만.", "하나 더."].entries()) {
    await composer.fill(text)
    await composer.press("Enter")
    await expect(panel.locator("[data-turn-time]")).toHaveCount(n + 1)
  }
  // opened again: what was said is there before anything is sent
  await page.reload()
  const log = panel.getByRole("region", { name: "Messages" })
  await expect(panel.locator("[data-turn-time]")).toHaveCount(3)
  await expect.poll(() => log.evaluate((el) => el.scrollHeight - el.clientHeight - el.scrollTop <= 8)).toBe(true)
  // the least the conversation is scrolled to from here on (its beginning: 0)
  await log.evaluate((el) => {
    const w = window as unknown as { least: number }
    w.least = el.scrollTop
    el.addEventListener("scroll", () => { w.least = Math.min(w.least, el.scrollTop) })
  })
  await composer.fill("또 하나.")
  await composer.press("Enter")
  await expect(panel.locator("[data-turn-time]")).toHaveCount(4)
  expect(await page.evaluate(() => (window as unknown as { least: number }).least)).toBeGreaterThan(100)
})

test("what is sent is shown at once, before Claude Code says it back, and is one message once it has", async ({ page, door }) => {
  // what Claude Code says is held back on its way to the page, until let go: so "at once" is seen, not raced
  let held: string[] | null = []
  let toPage: ((data: string) => void) | null = null
  await page.routeWebSocket(/\/live/, (ws) => {
    const server = ws.connectToServer()
    toPage = (data) => ws.send(data)
    server.onMessage((data) => {
      const said = String(data)
      if (held && JSON.parse(said).type === "message") held.push(said)
      else ws.send(said)
    })
  })
  const { panel, composer } = await openPanel(page, door)
  await composer.fill("첫 장을 읽고 ¶3이 무슨 내용인지 말해 줘.")
  await composer.press("Enter")
  // nothing of Claude Code's reaches the page while it is held, and the message is there, as written (whether Claude
  // Code has already said anything back to the server is its own pace, not the page's: not asked)
  await expect(panel.locator("[data-item=user]")).toHaveText("첫 장을 읽고 ¶3이 무슨 내용인지 말해 줘.")
  await expect.poll(() => held!.length).toBeGreaterThan(0)
  // let go: said back (in the recording's words), it is the one message
  const release = held!
  held = null
  for (const said of release) toPage!(said)
  await expect(panel.getByRole("button", { name: "Stop" })).toHaveCount(0)
  await expect(panel.locator("[data-item=user]")).toHaveText("이 책의 첫 장을 읽고, 세 번째 단락(¶3)이 무슨 내용인지 한 문장으로 말해 줘.")
})

test("a conversation nothing has been said in offers ways to begin: one chosen is put in the place to write, not sent", async ({ page, door }) => {
  const { panel, composer, items } = await openPanel(page, door)
  const start = panel.locator("[data-conversation-start]")
  await expect(start.getByRole("button")).toHaveText(["Translate this paragraph", "Check it against the glossary", "Point out what is hard to translate", "Summarize this chapter"])
  await start.getByRole("button", { name: "Check it against the glossary" }).click()
  await expect(composer).toHaveValue("이 단락의 번역이 용어집과 맞는지 확인해 줘.")
  await expect(composer).toBeFocused()
  await expect(items).toHaveCount(0)
  // once something is said, they are gone
  await composer.press("Enter")
  await expect(panel.locator("[data-item=user]")).toHaveCount(1)
  await expect(start).toHaveCount(0)
})

test("Shift+Enter makes a new line, an empty message is not sent, and Enter while Korean is being composed does not send", async ({ page, door }) => {
  const { panel, composer, items } = await openPanel(page, door)
  await composer.press("Enter")
  await composer.fill("   ")
  await composer.press("Enter")
  await expect(items).toHaveCount(0)
  await composer.fill("첫 줄")
  await composer.press("Shift+Enter")
  await page.keyboard.insertText("둘째 줄")
  await expect(composer).toHaveValue("첫 줄\n둘째 줄")
  await expect(items).toHaveCount(0)
  // a syllable still being composed: Enter belongs to the input method
  await composer.fill("")
  const ime = await page.context().newCDPSession(page)
  await ime.send("Input.imeSetComposition", { text: "한", selectionStart: 1, selectionEnd: 1 })
  await ime.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 229, nativeVirtualKeyCode: 229 })
  await page.waitForTimeout(200)
  await expect(items).toHaveCount(0)
  await expect(panel.locator("[data-item=user]")).toHaveCount(0)
})

test("the conversation is still there after the page is loaded again, and in another window, and a page that joins mid-turn ends with the same answer", async ({ page, door, browser }) => {
  const { panel, composer } = await openPanel(page, door)
  await composer.fill("첫 장을 읽어 줘.")
  await composer.press("Enter")
  await expect(panel.locator("[data-item=tool]").first()).toBeVisible()
  // loaded again while Claude is still answering
  await page.reload()
  await expect(page.locator("[data-claude]")).toBeVisible()
  await expect(page.locator("[data-claude] [data-item=text]").last()).toHaveText(answers[0]!)
  await expect(page.locator("[data-claude] [data-item=user]")).toHaveCount(1)
  await expect(page.locator("[data-claude]").getByRole("button", { name: "Stop" })).toHaveCount(0)
  // what was sent is not left to be written
  await expect(page.locator("[data-claude]").getByRole("textbox", { name: "Message Claude" })).toHaveValue("")
  // a window that never saw this one — another launch, as far as a browser knows — opens the conversation used last
  const other = await browser.newContext()
  try {
    const again = await openPanel(await other.newPage(), door)
    await expect(again.panel.locator("[data-item=text]").last()).toHaveText(answers[0]!)
    await expect(again.panel.locator("[data-item=user]")).toHaveCount(1)
  } finally {
    await other.close()
  }
})

test("what is being written to Claude is there after a reload and in another window, in its own conversation only; sent, it is gone", async ({ page, door, browser }) => {
  const { panel, composer } = await openPanel(page, door)
  await composer.fill("쓰다 만 글")
  // loaded again at once: kept as the page goes
  await page.reload()
  await expect(composer).toHaveValue("쓰다 만 글")
  const other = await browser.newContext()
  try {
    const again = await openPanel(await other.newPage(), door)
    await expect(again.composer).toHaveValue("쓰다 만 글")
  } finally {
    await other.close()
  }
  // another conversation has nothing written; the first's is let go with it
  await panel.getByRole("button", { name: "New conversation" }).click()
  await expect(composer).toHaveValue("")
  await page.reload()
  await expect(composer).toHaveValue("")

  await composer.fill("첫 장을 읽어 줘.")
  await composer.press("Enter")
  await expect(panel.locator("[data-item=user]")).toHaveCount(1)
  await expect(composer).toHaveValue("")
  await page.reload()
  await expect(panel.locator("[data-item=user]")).toHaveCount(1)
  await expect(composer).toHaveValue("")
})

test("Stop asks the server to stop the turn; ⌘L opens and closes the panel, and what was being written is still there", async ({ page, door }) => {
  const sent: string[] = []
  page.on("websocket", (ws) => ws.on("framesent", (frame) => sent.push(String(frame.payload))))
  const letTurnEnd = await holdTurnEnd(page)
  const { panel, composer } = await openPanel(page, door)
  await composer.fill("첫 장을 읽어 줘.")
  await composer.press("Enter")
  await panel.getByRole("button", { name: "Stop" }).click()
  await expect.poll(() => sent.some((frame) => JSON.parse(frame).type === "stop")).toBe(true)
  letTurnEnd()
  await expect(panel.locator("[data-item=text]").last()).toHaveText(answers[0]!)
  await composer.fill("쓰다 만 글")
  await page.locator("header").click()
  await page.keyboard.press("ControlOrMeta+l")
  await expect(panel).toBeHidden()
  await page.keyboard.press("ControlOrMeta+l")
  await expect(panel).toBeVisible()
  await expect(composer).toBeFocused()
  await expect(composer).toHaveValue("쓰다 만 글")
})

test("a new conversation begins empty; the one before is in the list and opens again, here and after a reload", async ({ page, door }) => {
  const { panel, composer, items } = await openPanel(page, door)
  await composer.fill("지난 대화를 다시 여는 시험")
  await composer.press("Enter")
  await expect(panel.locator("[data-item=text]").last()).toHaveText(answers[0]!)
  await expect(panel.getByRole("button", { name: "Stop" })).toHaveCount(0)

  // what was being written belongs to the conversation it was written in
  await composer.fill("쓰다 만 글")
  await panel.getByRole("button", { name: "New conversation" }).click()
  await expect(items).toHaveCount(0)
  await expect(composer).toBeFocused()
  await expect(composer).toHaveValue("")
  // nothing was said in the new one: it is not in the list; the one before is, under how it began
  await panel.getByRole("button", { name: "Conversations" }).click()
  const listed = page.locator("[data-conversation-id]")
  await expect(listed.filter({ hasText: "지난 대화를 다시 여는 시험" })).toHaveCount(1)
  await expect(page.locator("[data-conversation-id][aria-current=true]")).toHaveCount(0)
  await listed.filter({ hasText: "지난 대화를 다시 여는 시험" }).click()
  await expect(listed).toHaveCount(0)
  await expect(panel.locator("[data-item=user]")).toHaveCount(1)
  await expect(panel.locator("[data-item=text]").last()).toHaveText(answers[0]!)
  await expect(composer).toBeFocused()
  // it is this window's conversation now
  await page.reload()
  await expect(page.locator("[data-claude] [data-item=text]").last()).toHaveText(answers[0]!)
  await page.locator("[data-claude]").getByRole("button", { name: "Conversations" }).click()
  await expect(page.locator("[data-conversation-id][aria-current=true]")).toHaveText(/지난 대화를 다시 여는 시험/)
})

test("the panel is inside the page's card, beside the book: its width is dragged, kept while it is closed, and never under its least", async ({ page, door, api }) => {
  // the width is the app's, kept by the server for every test of this run: begun from nothing set
  await api("saveSettings", { claudeWidth: null })
  const { panel } = await openPanel(page, door)
  await expect(page.locator("[data-slot=sidebar-inset] [data-claude]")).toHaveCount(1)
  const width = async () => Math.round((await panel.boundingBox())!.width)
  expect(await width()).toBe(384)
  // the book is beside it, and still scrolls (on a chapter longer than the window: the first may be a dedication of one line)
  const sizes = (await page.locator("[data-chapter-id] [data-slot=sidebar-menu-badge]").allInnerTexts()).map((text) => Number(text.split("/").at(-1)))
  const long = sizes.findIndex((n) => n >= 20)
  await page.locator("[data-chapter-id] button").nth(long).click()
  await expect(page.locator("[data-segment-id]")).toHaveCount(sizes[long]!)
  const book = (await page.locator("[data-body]").boundingBox())!
  expect(book.x + book.width).toBeLessThanOrEqual((await panel.boundingBox())!.x)
  await page.locator("[data-segment-id]").last().scrollIntoViewIfNeeded()
  await expect.poll(() => page.locator("[data-body]").evaluate((el) => el.scrollTop)).toBeGreaterThan(0)

  const handle = page.locator("[data-slot=sidebar-inset] > [data-slot=resizable-panel-group] > [data-slot=resizable-handle]")
  const drag = async (by: number) => {
    const at = (await handle.boundingBox())!
    await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2)
    await page.mouse.down()
    await page.mouse.move(at.x + at.width / 2 + by, at.y + at.height / 2, { steps: 5 })
    await page.mouse.up()
  }
  await drag(-100)
  await expect.poll(width).toBe(484)
  await page.locator("header").click()
  await page.keyboard.press("ControlOrMeta+l")
  await expect(panel).toBeHidden()
  await page.keyboard.press("ControlOrMeta+l")
  await expect.poll(width).toBe(484)
  await drag(600)
  await expect.poll(width).toBe(320)

  // the server keeps it: a window that never saw this one — another launch, as far as a browser knows — opens as wide
  await expect.poll(async () => (await api("getSettings", {})).body).toMatchObject({ claudeWidth: 320 })
  await drag(-130)
  await expect.poll(width).toBe(450)
  await expect.poll(async () => (await api("getSettings", {})).body).toMatchObject({ claudeWidth: 450 })
  const another = await page.context().browser()!.newContext()
  try {
    const opened = await openPanel(await another.newPage(), door)
    await expect.poll(async () => Math.round((await opened.panel.boundingBox())!.width)).toBe(450)
  } finally {
    await another.close()
    await api("saveSettings", { claudeWidth: null })
  }
})

test("the conversation opens as a page in the book's place: the same one as beside the book, never shown in both", async ({ page, door }) => {
  const { panel, composer } = await openPanel(page, door)
  await composer.fill("가운데에서도 같은 대화")
  await composer.press("Enter")
  await expect(panel.locator("[data-item=text]").last()).toHaveText(answers[0]!)
  await composer.fill("쓰다 만 글")

  await panel.getByRole("button", { name: "Open as a page" }).click()
  // one conversation, in the book's place: what was said and what was being written with it, its name in the window's header
  const chat = page.locator("[data-claude]")
  await expect(chat).toHaveCount(1)
  await expect(page.locator("aside [data-claude]")).toHaveCount(0)
  await expect(page.locator("[data-body]")).toHaveCount(0)
  await expect(chat.locator("[data-item=user]")).toHaveCount(1)
  await expect(chat.locator("[data-item=text]").last()).toHaveText(answers[0]!)
  await expect(chat.locator("header [data-conversation-title]")).toHaveText("가운데에서도 같은 대화")
  const composed = chat.getByRole("textbox", { name: "Message Claude" })
  await expect(composed).toBeFocused()
  await expect(composed).toHaveValue("쓰다 만 글")
  await expect(page.locator("[data-sidebar=menu-button][aria-current=true]")).toHaveText("Chat")
  // nothing else to show beside it: the panel does not open, by its button or by ⌘L
  await expect(page.getByRole("button", { name: "Claude", exact: true })).toBeDisabled()
  await page.keyboard.press("ControlOrMeta+l")
  await expect(page.locator("aside [data-claude]")).toHaveCount(0)

  // a chapter in its place again: the conversation is beside it, as it was, still with what was being written
  await page.locator("[data-chapter-id] button").first().click()
  await expect(page.locator("[data-body]")).toBeVisible()
  await expect(page.locator("aside [data-claude]")).toHaveCount(1)
  await expect(panel.getByRole("textbox", { name: "Message Claude" })).toHaveValue("쓰다 만 글")
  await expect(page.getByRole("button", { name: "Claude", exact: true })).toBeEnabled()
  // and the sidebar opens it as a page again
  await page.locator("[data-sidebar=menu-button]", { hasText: "Chat" }).click()
  await expect(page.locator("aside [data-claude]")).toHaveCount(0)
  await expect(chat.locator("[data-item=text]").last()).toHaveText(answers[0]!)
})
