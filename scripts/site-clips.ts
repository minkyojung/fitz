// The site's clips (docs/demo.md): the real app, on the demo book, doing each of the four things the page says — filmed in
// a browser with no window, as the tests drive it.
//
//   node scripts/site-clips.ts [folder]      (site/public/clips unless one is given; needs ffmpeg, and app/dist built)
//
// Each clip is its own book, made anew (scripts/demo-book.ts), served by the real server, with a recording answering in
// place of the agent (server/agent/fixtures/demo.made.jsonl: no model is called). What is staged, and only this:
//   - a pointer is drawn (a browser with no window has none to film), and the sidebar is folded before filming begins;
//   - in "ask", the place to write says "Message the agent" and the model's button is hidden: the page names no model.
// Everything else on screen is the app as it is.
import { execFileSync, spawn } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { chromium, type Locator, type Page } from "@playwright/test"

import { DEMO, makeDemoBook } from "./demo-book.ts"

const ROOT = resolve(import.meta.dirname, "..")
const CLIENT = join(ROOT, "app/dist")
const TOKEN = "clips-of-the-demo-book-0123456789abcdef"
const SIZE = { width: 1280, height: 800 }
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** The pointer, drawn: where the mouse is, and a ring as it is pressed. */
const POINTER = () => {
  const dot = document.createElement("div")
  dot.style.cssText = "position:fixed;z-index:2147483647;left:0;top:0;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;background:rgba(20,20,20,.28);border:1.5px solid rgba(255,255,255,.9);box-shadow:0 1px 4px rgba(0,0,0,.25);pointer-events:none;transition:transform .12s ease"
  const at = (e: MouseEvent) => { dot.style.left = `${e.clientX}px`; dot.style.top = `${e.clientY}px` }
  document.addEventListener("mousemove", at, true)
  document.addEventListener("mousedown", () => { dot.style.transform = "scale(.7)" }, true)
  document.addEventListener("mouseup", () => { dot.style.transform = "" }, true)
  document.addEventListener("DOMContentLoaded", () => document.body.append(dot))
}

/** A book of its own, the server on it, and a page of the app opened on its first chapter with the sidebar folded. */
async function stage(video: string) {
  const dir = mkdtempSync(join(tmpdir(), "fitz-clip-"))
  await makeDemoBook(dir)
  const child = spawn(process.execPath, [join(ROOT, "server/main.ts")], { stdio: ["ignore", "ignore", "inherit", "ipc"] })
  const port = await new Promise<number>((done, fail) => {
    child.once("message", (m: { ready: { port: number } }) => done(m.ready.port))
    child.once("exit", (code) => fail(new Error(`the server ended with ${code} before it was ready`)))
    child.send({ start: { port: 0, token: TOKEN, dbPath: join(dir, "book.db"), backupDir: join(dir, "backups"), pagesDir: join(dir, "pages"), agentDir: join(dir, "agent"), sessionsDir: join(dir, "sessions"), settingsPath: join(dir, "settings.json"), clientDir: CLIENT, claudeRecording: "demo.made", claudeSignedIn: true, theme: "light" } })
  })
  const origin = `http://127.0.0.1:${port}`
  const api = async (name: string, params: unknown) => {
    const res = await fetch(`${origin}/api/${name}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(params) })
    if (!res.ok) throw new Error(`${name}: ${res.status} ${await res.text()}`)
    return res.json() as Promise<any>
  }
  const browser = await chromium.launch()
  const context = await browser.newContext({ viewport: SIZE, colorScheme: "light", recordVideo: { dir: video, size: SIZE } })
  const began = Date.now()
  await context.addInitScript(POINTER)
  const page = await context.newPage()
  await page.goto(`${origin}/?token=${TOKEN}`)
  await page.locator("[data-segment-id]").first().waitFor()
  await page.locator("[data-slot=sidebar-trigger]").click()
  await page.locator("[data-slot=sidebar][data-state=collapsed]").waitFor()
  return {
    page,
    api,
    /** Seconds of film so far: where the clip is cut from. */
    now: () => (Date.now() - began) / 1000,
    async end() {
      const film = await page.video()!.path()
      await context.close()
      await browser.close()
      child.kill()
      rmSync(dir, { recursive: true, force: true })
      return film
    },
  }
}

const row = (page: Page, id: number) => page.locator(`[data-segment-id="${id}"]`)
/** Bring a paragraph a third of the way down the window, and let the scroll come to rest. */
async function show(page: Page, id: number, from = 0.3) {
  await row(page, id).evaluate((el, from) => {
    const body = el.closest("[data-body]")!
    body.scrollTo({ top: body.scrollTop + el.getBoundingClientRect().top - body.getBoundingClientRect().top - body.clientHeight * from })
  }, from)
  await wait(300)
}
/** Move the pointer to the middle of something, as a hand does, and rest on it. */
async function to(page: Page, target: Locator, rest = 250) {
  const box = (await target.boundingBox())!
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 28 })
  await wait(rest)
}
async function press(page: Page, target: Locator) {
  await to(page, target)
  await target.click()
}
/** Type as a person does: unevenly, a little longer after a sentence. */
async function type(page: Page, text: string, each = 38) {
  for (const ch of text) {
    await page.keyboard.insertText(ch)
    await wait(/[.,!?]/.test(ch) ? each * 5 : ch === " " ? each * 1.6 : each * (0.7 + ((ch.codePointAt(0)! * 7) % 10) / 14))
  }
}
/** Drag over some words of one side of a paragraph, said once there. */
async function choose(page: Page, side: Locator, words: string) {
  const at = await side.evaluate((root, words) => {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    let text = ""
    const nodes: { node: Text; from: number }[] = []
    for (let n = walker.nextNode() as Text | null; n; n = walker.nextNode() as Text | null) {
      nodes.push({ node: n, from: text.length })
      text += n.data
    }
    const start = text.indexOf(words)
    if (start === -1 || text.indexOf(words, start + 1) !== -1) return null
    const point = (offset: number) => {
      const hit = nodes.findLast((n) => n.from <= offset)!
      return [hit.node, offset - hit.from] as const
    }
    const range = document.createRange()
    range.setStart(...point(start))
    range.setEnd(...point(start + words.length))
    const rects = range.getClientRects()
    const first = rects[0]!
    const last = rects[rects.length - 1]!
    return { fromX: first.left + 1, fromY: first.top + first.height / 2, toX: last.right - 1, toY: last.top + last.height / 2 }
  }, words)
  if (!at) throw new Error(`“${words}” is not said once there`)
  await page.mouse.move(at.fromX, at.fromY, { steps: 24 })
  await wait(200)
  await page.mouse.down()
  await page.mouse.move(at.toX, at.toY, { steps: 22 })
  await wait(120)
  await page.mouse.up()
  await wait(450)
}

const first = DEMO.chapters[0]!.paragraphs
/** ¶12, the paragraph left untranslated: its translation as the demo has it, and its opening sentences. */
const TWELVE = first[11]!.typedInVideo!
const OPENING = TWELVE.split(/(?<=다\. )/).slice(0, 2).join("").trim()
const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })

const CLIPS: Record<string, (s: Awaited<ReturnType<typeof stage>>) => Promise<number>> = {
  /** An empty paragraph translated where it stands. */
  async translate({ page, now }) {
    await show(page, 12, 0.22)
    const from = now()
    await wait(500)
    await press(page, row(page, 12).locator("[data-side=target]"))
    await wait(350)
    await type(page, OPENING)
    await wait(500)
    // left: saved, and read again where it was written
    await page.locator("header").click({ position: { x: 640, y: 20 } })
    await wait(1400)
    return from
  },

  /** The agent asked about a sentence; its change, as a card; allowed. */
  async ask({ page, now }) {
    await show(page, 11, 0.12)
    await page.getByRole("button", { name: "Claude" }).click()
    const panel = page.locator("[data-claude]")
    const box = panel.getByRole("textbox", { name: "Message Claude" })
    await box.waitFor()
    // the page names no model (see the head of this file)
    await box.evaluate((el: HTMLTextAreaElement) => { el.placeholder = "Message the agent" })
    await page.addStyleTag({ content: '[data-claude] [aria-label^="Model and effort"] { visibility: hidden }' })
    await show(page, 11, 0.12)
    const from = now()
    await wait(400)
    await press(page, box)
    await type(page, "Is there a sentence here that reads stiffly in Korean?", 26)
    await wait(300)
    await page.keyboard.press("Enter")
    const allow = panel.getByRole("button", { name: "Allow", exact: true })
    await allow.waitFor()
    await wait(1700)
    await to(page, allow, 650)
    await allow.click()
    await panel.locator("[data-turn-time]").waitFor()
    await wait(1800)
    return from
  },

  /** An author's note placed at the words of the translation that match the source's. */
  async annotate({ page, api, now }) {
    const { version } = (await api("listSegments", { chapterId: 1 })).find((s: { id: number }) => s.id === 12)
    await api("updateSegment", { id: 12, patch: { targetDoc: doc(TWELVE) }, expectVersion: version })
    await row(page, 12).locator("[data-side=target] p").first().waitFor()
    await show(page, 12, 0.2)
    const from = now()
    await wait(700)
    // the source says where the note is: look there first
    await to(page, row(page, 12).locator("[data-side=source] [data-note-words]"), 700)
    await choose(page, row(page, 12).locator("[data-side=target]"), "스프링 폴로")
    await press(page, page.locator("[data-selection-bar]").getByRole("button", { name: /^Place note/ }))
    await row(page, 12).locator("[data-side=target] [data-note-words]").waitFor()
    await page.mouse.move(900, 620, { steps: 20 })
    await wait(1600)
    return from
  },

  /** A memo written on words chosen, then listed under the paragraph. */
  async decide({ page, now }) {
    await show(page, 11, 0.16)
    const from = now()
    await wait(500)
    await choose(page, row(page, 11).locator("[data-side=target]"), "미치광이라 불렀지만")
    const bar = page.locator("[data-selection-bar]")
    await press(page, bar.getByRole("button", { name: "Memo" }))
    await wait(300)
    await type(page, "원문은 crazy. ‘미치광이’가 세다면 ‘정신 나간 사람’도 후보.", 34)
    await wait(350)
    // its third kind: how it is put in Korean
    await page.keyboard.press("Control+Meta+Digit3")
    await wait(700)
    await press(page, bar.getByRole("button", { name: "Add memo" }))
    await row(page, 11).locator("[data-memo-words]").waitFor()
    await page.mouse.move(980, 640, { steps: 20 })
    await wait(1800)
    return from
  },
}

const [out = join(ROOT, "site/public/clips"), ...only] = process.argv.slice(2)
if (!existsSync(join(CLIENT, "index.html"))) throw new Error(`no built page at ${CLIENT} — build it with: pnpm --dir app build`)
mkdirSync(out, { recursive: true })
const films = mkdtempSync(join(tmpdir(), "fitz-films-"))
for (const [name, film] of Object.entries(CLIPS)) {
  if (only.length && !only.includes(name)) continue
  const s = await stage(films)
  // filmed or not, the book, the server and the browser go
  const from = await film(s).catch(async (e: unknown) => {
    await s.end()
    throw e
  })
  const raw = await s.end()
  const to = join(out, `${name}.mp4`)
  // cut from where the clip begins; H.264 any browser plays, no sound, its index first so it starts at once
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-ss", from.toFixed(2), "-i", raw, "-an", "-c:v", "libx264", "-crf", "24", "-preset", "slow", "-pix_fmt", "yuv420p", "-movflags", "+faststart", to])
  // its first frame, shown until the clip has come
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", to, "-frames:v", "1", "-q:v", "3", join(out, `${name}.jpg`)])
  console.log(`${name}: ${to}`)
}
rmSync(films, { recursive: true, force: true })
