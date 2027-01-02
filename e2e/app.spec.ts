// The real app: Electron started as a person starts it, with a profile of its own, on the development copy.
import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"

import { _electron as electron, expect, test, type ElectronApplication } from "@playwright/test"

import { LATEST } from "../server/migrate.ts"
import { PAGES, bookCopy } from "../server/testing.ts"
import { leaveEditor } from "./editing.ts"
import { chooseTheme, openSettings, themeShown } from "./settings.ts"

const ROOT = resolve(import.meta.dirname, "..")
/** What Electron is started on: this repository (its package names electron/main.ts), or — FITZ_APP — the built shell
 *  (scripts/build.ts), as an installed app runs it. */
const APP = process.env.FITZ_APP ? resolve(ROOT, process.env.FITZ_APP) : ROOT

const alive = (pid: number) => { try { process.kill(pid, 0); return true } catch { return false } }
const gone = async (pid: number, what: string) => {
  await expect.poll(() => alive(pid), { message: `${what} (pid ${pid}) has ended`, timeout: 10_000 }).toBe(false)
}

/** The app launched, with what it printed and a way to wait for a line of it. `again` launches it on the profile
 *  and the book of an earlier launch: the same person opening the app once more. `home`: told its home and not where
 *  the book is, as an installed app finds its own (server/places.ts). */
async function launch(again?: { profile: string; book: { path: string; backupDir: string } }, home?: string) {
  if (!existsSync(join(ROOT, "app/dist/index.html"))) throw new Error("no built page — build it with: pnpm --dir app build")
  const profile = again?.profile ?? mkdtempSync(join(tmpdir(), "fitz-app-"))
  // a book of its own, as the prototype left it: the app migrates it on opening, as it will the real one
  const book = again?.book ?? (await bookCopy(join(profile, "book"), "prototype"))
  const app = await electron.launch({ args: [APP, `--user-data-dir=${profile}`], env: { ...process.env, ...(home === undefined ? { FITZ_DB: book.path } : { FITZ_HOME: home }), FITZ_PAGES_DIR: PAGES, FITZ_PORT: "0" } })
  let output = ""
  app.process().stdout?.on("data", (d) => { output += d })
  app.process().stderr?.on("data", (d) => { output += d })
  /** Every match of `pattern` printed so far, once there are at least `n`. */
  const printed = async (pattern: RegExp, n = 1) => {
    await expect.poll(() => [...output.matchAll(pattern)].length, { message: `${pattern} printed ${n} time(s)\n${output}`, timeout: 15_000 }).toBeGreaterThanOrEqual(n)
    return [...output.matchAll(pattern)]
  }
  const serverPids = async (n = 1) => (await printed(/\[shell\] server ready pid=(\d+)/g, n)).map((m) => Number(m[1]))
  return { app, pid: app.process().pid!, profile, book, printed, serverPids }
}

let running: { app: ElectronApplication; pid: number; profile: string } | null = null
test.afterEach(async () => {
  if (!running) return
  if (alive(running.pid)) await running.app.close().catch(() => {})
  if (alive(running.pid)) process.kill(running.pid, "SIGKILL")
  rmSync(running.profile, { recursive: true, force: true })
  running = null
})

test("the app opens on the book, as the database holds it", async () => {
  const launched = await launch()
  running = launched
  const page = await launched.app.firstWindow()
  const sql = new DatabaseSync(launched.book.path, { readOnly: true })
  try {
    const count = (query: string) => Number(Object.values(sql.prepare(query).get() ?? {})[0])
    const book = sql.prepare("SELECT title FROM book ORDER BY id LIMIT 1").get()!
    await expect(page).toHaveTitle(String(book.title))
    await expect(page.locator("[data-chapter-id]")).toHaveCount(count("SELECT count(*) FROM chapter"))
    const first = sql.prepare("SELECT id FROM chapter ORDER BY idx LIMIT 1").get()!
    await expect(page.locator("[data-segment-id]")).toHaveCount(count(`SELECT count(*) FROM segment WHERE chapter_id = ${Number(first.id)}`))

    // what the sidebar says of each chapter adds up to the whole book
    const badges = await page.locator("[data-chapter-id] [data-slot=sidebar-menu-badge]").allTextContents()
    const sum = (i: number) => badges.reduce((n, b) => n + Number(b.split("/")[i]), 0)
    expect(sum(1)).toBe(count("SELECT count(*) FROM segment"))
    expect(sum(0)).toBe(count("SELECT count(*) FROM segment WHERE target_doc IS NOT NULL"))
    test.info().annotations.push({ type: "shown", description: `chapters ${badges.length}, paragraphs ${sum(1)}, translated ${sum(0)}` })
  } finally {
    sql.close()
  }
  expect(new URL(page.url()).search, "the token has left the address").toBe("")

  // the book it opened was the prototype's; it is now this app's version, with what it was kept beside it
  const opened = new DatabaseSync(launched.book.path, { readOnly: true })
  try {
    expect(Object.values(opened.prepare("PRAGMA user_version").get() ?? {})[0]).toBe(LATEST)
    expect(Object.values(opened.prepare("PRAGMA journal_mode").get() ?? {})[0]).toBe("wal")
  } finally {
    opened.close()
  }
  // the migration's backup; beside it the day's copies have a folder of their own
  expect(readdirSync(join(launched.book.path, "..", "backups")).filter((name) => name.endsWith(".db"))).toHaveLength(1)
  await expect.poll(() => existsSync(join(launched.book.path, "..", "backups", "daily")) && readdirSync(join(launched.book.path, "..", "backups", "daily")).length).toBe(1)
  const shown = await launched.printed(/\[shell\] window shown (\d+) ms after launch/g)
  test.info().annotations.push({ type: "startup", description: `window shown ${shown[0]?.[1]} ms after launch` })
})

test("the window is closed off from Node and from other sites", async () => {
  const launched = await launch()
  running = launched
  const page = await launched.app.firstWindow()
  await expect(page.locator("[data-chapter-id]").first()).toBeVisible()

  const prefs = await launched.app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0]
    // not in Electron's types; it is what the window was really made with
    const p = (w?.webContents as unknown as { getLastWebPreferences(): Record<string, unknown> } | undefined)?.getLastWebPreferences()
    return { windows: BrowserWindow.getAllWindows().length, visible: w?.isVisible(), sandbox: p?.sandbox, contextIsolation: p?.contextIsolation, nodeIntegration: p?.nodeIntegration }
  })
  expect(prefs).toEqual({ windows: 1, visible: true, sandbox: true, contextIsolation: true, nodeIntegration: false })
  expect(await page.evaluate(() => [typeof (globalThis as any).require, typeof (globalThis as any).process])).toEqual(["undefined", "undefined"])

  const here = page.url()
  expect(await page.evaluate(() => window.open("https://example.invalid/") === null)).toBe(true)
  await page.evaluate(() => { location.href = "https://example.invalid/" })
  await page.waitForTimeout(300)
  expect(page.url()).toBe(here)
  expect(await launched.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
})

test("the window is not made smaller than the book can be read in: 720 by 480", async () => {
  const launched = await launch()
  running = launched
  await launched.app.firstWindow()
  expect(await launched.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.getMinimumSize())).toEqual([720, 480])
})

test("the page's header is the window's: level with its buttons, clear of them, and the window is moved by it", async () => {
  const launched = await launch()
  running = launched
  const page = await launched.app.firstWindow()
  await expect(page.locator("[data-segment-id]").first()).toBeVisible()
  const rect = async (selector: string) => (await page.locator(selector).first().boundingBox())!

  // no title bar above the page
  const { height, buttons } = await launched.app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0]!
    return { height: w.getBounds().height, buttons: w.getWindowButtonPosition() }
  })
  expect(await page.evaluate(() => innerHeight)).toBe(height)
  // the window's buttons are 14 high, and the area they are in says so: 25 above, 25 below
  const header = await rect("header")
  expect(header.height).toBe(48)
  expect(header.y + header.height / 2, "the header's middle is the buttons'").toBe(buttons!.y + 7)

  // a button where the window is moved by is the page's to click; a popup over it too
  const strip = page.locator("body > [aria-hidden=true]").first()
  const region = (el: Element) => getComputedStyle(el).getPropertyValue("app-region")
  expect(await strip.evaluate(region)).toBe("drag")
  expect((await strip.boundingBox())!).toEqual({ x: 0, y: 0, width: await page.evaluate(() => innerWidth), height: header.y + header.height })
  await page.getByRole("button", { name: "Claude" }).click()
  await page.getByRole("button", { name: "Conversations" }).click()
  await expect(page.locator("[data-slot=popover-content]")).toBeVisible()
  const onStrip = await page.locator("button, a[href], input, textarea, [data-base-ui-portal] > *").evaluateAll((all, foot) => all
    .filter((el) => el.getBoundingClientRect().top < foot || el.matches("[data-base-ui-portal] > *"))
    .map((el) => [el.getAttribute("aria-label") ?? el.textContent, getComputedStyle(el).getPropertyValue("app-region")]), header.y + header.height)
  expect(onStrip.length, "the trigger, Claude, its panel's two, and the popup").toBeGreaterThanOrEqual(5)
  expect(onStrip.filter(([, r]) => r !== "no-drag")).toEqual([])
  await page.keyboard.press("Escape")

  // with the sidebar put away, what stands first in the header begins after the buttons, however large the page is drawn
  await page.locator("[data-slot=sidebar-trigger]").click()
  await expect(page.locator("[data-slot=sidebar][data-state=collapsed]")).toHaveCount(1)
  const width = await page.evaluate(() => innerWidth)
  for (const zoom of [0.5, 0.8, 1, 1.5, 2]) {
    await launched.app.evaluate(({ BrowserWindow }, z) => BrowserWindow.getAllWindows()[0]!.webContents.setZoomFactor(z), zoom)
    await expect.poll(() => page.evaluate(() => innerWidth)).toBe(Math.floor(width / zoom))
    // where things come to rest, not where they pass on the way; one run by scrolling (the conversation's fade) is never done
    await expect.poll(() => page.evaluate(() => document.getAnimations().filter((a) => a.timeline === document.timeline).length), { message: "all is still" }).toBe(0)
    // three of 14, 9 apart: the last one ends at 80
    expect((await rect("[data-slot=sidebar-trigger]")).x * zoom, `the trigger is right of the window's buttons at ${zoom}`).toBeGreaterThanOrEqual(80)
    const { y, height: tall } = await rect("header")
    expect((y + tall) * zoom, `the window's buttons are within the header at ${zoom}`).toBeGreaterThanOrEqual(buttons!.y + 14)
  }
})

test("a server that dies is started again and the book comes back", async () => {
  const launched = await launch()
  running = launched
  const page = await launched.app.firstWindow()
  await expect(page.locator("[data-chapter-id]").first()).toBeVisible()
  const [first] = await launched.serverPids()
  process.kill(first!, "SIGKILL")
  const [, second] = await launched.serverPids(2)
  expect(second).not.toBe(first)
  await expect(page.locator("[data-segment-id]").first()).toBeVisible()
  await expect(page.getByRole("alert")).toHaveCount(0)
})

test("what the shell, the server and the page say is kept in the log beside the book, and the token is not", async () => {
  const launched = await launch()
  running = launched
  const page = await launched.app.firstWindow()
  await expect(page.locator("[data-chapter-id]").first()).toBeVisible()
  await page.evaluate(() => {
    console.error("a page's error, for the log")
    void Promise.reject(new Error("a promise nobody waited for"))
  })
  const file = join(launched.book.path, "..", "logs", "fitz.log")
  const kept = () => (existsSync(file) ? readFileSync(file, "utf8") : "")
  await expect.poll(kept).toContain("[page] a page's error, for the log")
  await expect.poll(kept).toContain("a promise nobody waited for")
  const text = kept()
  expect(text).toMatch(/ info {2}\[shell\] server ready pid=/)
  expect(text).toMatch(/ info {2}\[server\] book migrated from version 0/)
  expect(text, "the token is never written").not.toMatch(/token=(?!\[hidden\])/)
})

test("the menu bar is Electron's own menus, editing keys and all, with Restore under File, Appearance under View and Show Logs under Help", async () => {
  const launched = await launch()
  running = launched
  await launched.app.firstWindow()
  // Electron gives the roles back in lower case, whatever its types say
  const menus = await launched.app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()?.items.map((menu) => ({ name: menu.role?.toLowerCase() ?? menu.label, items: menu.submenu?.items.map((item) => item.role?.toLowerCase() ?? item.label) ?? [] })),
  )
  expect(menus?.map((m) => m.name)).toEqual(["appmenu", "File", "editmenu", "View", "windowmenu", "help"])
  expect(menus?.find((m) => m.name === "File")?.items).toEqual(["Restore from a Backup…", "", "close"])
  // View is its role's items, in its order, with Appearance before full screen
  expect(menus?.find((m) => m.name === "View")?.items).toEqual(["reload", "forcereload", "toggledevtools", "", "resetzoom", "zoomin", "zoomout", "", "Appearance", "", "togglefullscreen"])
  expect(menus?.find((m) => m.name === "editmenu")?.items).toEqual(expect.arrayContaining(["undo", "redo", "cut", "copy", "paste", "selectall"]))
  expect(menus?.find((m) => m.name === "appmenu")?.items).toEqual(expect.arrayContaining(["quit"]))
  expect(menus?.find((m) => m.name === "help")?.items).toEqual(["Show Logs"])
})

test("a copy picked from File ▸ Restore from a Backup… is put back, even today's: the book as it was then, and as it is now kept", async () => {
  const launched = await launch()
  running = launched
  const page = await launched.app.firstWindow()
  await expect(page.locator("[data-segment-id]").first()).toBeVisible()
  const backups = join(launched.book.path, "..", "backups")
  const daily = join(backups, "daily")
  await expect.poll(() => (existsSync(daily) ? readdirSync(daily).length : 0)).toBe(1)
  const picked = join(daily, readdirSync(daily)[0]!)

  // the book changed after today's copy: the server, stopped to put the copy back, takes today's copy again as it goes
  const verifiedOf = (path: string, id: number) => {
    const db = new DatabaseSync(path, { readOnly: true })
    try { return Number(Object.values(db.prepare("SELECT verified FROM segment WHERE id = ?").get(id) ?? {})[0]) } finally { db.close() }
  }
  const book = new DatabaseSync(launched.book.path)
  const id = Number(Object.values(book.prepare("SELECT id FROM segment ORDER BY id LIMIT 1").get() ?? {})[0])
  const was = verifiedOf(picked, id)
  book.prepare("UPDATE segment SET verified = ? WHERE id = ?").run(1 - was, id)
  book.close()

  await launched.app.evaluate(({ dialog }, path) => {
    dialog.showOpenDialog = (async () => ({ canceled: false, filePaths: [path] })) as unknown as typeof dialog.showOpenDialog
    dialog.showMessageBox = (async () => ({ response: 0, checkboxChecked: false })) as unknown as typeof dialog.showMessageBox
  }, picked)
  await launched.app.evaluate(({ Menu }) => {
    const file = Menu.getApplicationMenu()?.items.find((menu) => menu.label === "File")
    file?.submenu?.items.find((item) => item.label === "Restore from a Backup…")?.click()
  })
  await launched.printed(/\[server\] the book was put back from /g)
  await launched.serverPids(2)
  await expect(page.locator("[data-segment-id]").first()).toBeVisible()

  expect(verifiedOf(launched.book.path, id), "the book is today's copy as it was picked").toBe(was)
  const kept = readdirSync(backups).find((name) => /^book\.before-restore\.\d{8}-\d{6}\.db$/.test(name))
  expect(kept).toBeTruthy()
  expect(verifiedOf(join(backups, kept!), id), "the book as it was is kept").toBe(1 - was)
})

test("a page whose process dies is loaded again, and the book comes back", async () => {
  const launched = await launch()
  running = launched
  const page = await launched.app.firstWindow()
  await expect(page.locator("[data-segment-id]").first()).toBeVisible()
  await launched.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]?.webContents.forcefullyCrashRenderer())
  await launched.printed(/\[shell\] the page stopped \(killed, exit code -?\d+\); loading it again \(1 of 2\)/g)
  // the page as the main process sees it: the crashed page's handle in the test does not outlive its process
  const drawn = () => launched.app.evaluate(async ({ BrowserWindow }) => {
    const contents = BrowserWindow.getAllWindows()[0]?.webContents
    if (!contents || contents.isCrashed()) return 0
    return Number(await contents.executeJavaScript("document.querySelectorAll('[data-segment-id]').length").catch(() => 0))
  })
  await expect.poll(drawn, { timeout: 15_000 }).toBeGreaterThan(0)
})

test("quitting the app stops its server", async () => {
  const launched = await launch()
  running = launched
  await launched.app.firstWindow()
  const [server] = await launched.serverPids()
  await launched.app.close()
  await gone(server!, "the server")
  await gone(launched.pid, "the app")
})

test("what was saved and what was being typed are both there when the app is opened again, even after it was killed", async () => {
  const first = await launch()
  running = first
  const page = await first.app.firstWindow()
  const sql = new DatabaseSync(first.book.path, { readOnly: true })
  try {
    // two untranslated paragraphs, one after the other, and one more after them: Tab goes from the first to the second,
    // and from the second on to the third
    const pair = sql.prepare(`SELECT a.id saved, b.id typing, a.chapter_id FROM segment a
      JOIN segment b ON b.chapter_id = a.chapter_id AND b.idx = a.idx + 1
      JOIN segment c ON c.chapter_id = a.chapter_id AND c.idx = a.idx + 2
      WHERE a.target_doc IS NULL AND b.target_doc IS NULL ORDER BY a.chapter_id, a.idx LIMIT 1`).get()!
    const [saved, typing] = [pair.saved, pair.typing].map((id) => ({ id: Number(id), chapterId: Number(pair.chapter_id) }))
    const target = (id: number, on = page) => on.locator(`[data-segment-id="${id}"] [data-side=target]`)
    const editor = (id: number, on = page) => on.locator(`[data-segment-id="${id}"] [contenteditable=true]`)
    await page.locator(`[data-chapter-id="${saved!.chapterId}"] button`).click()

    // one translation saved by leaving it…
    await target(saved!.id).click()
    await expect(editor(saved!.id)).toBeFocused()
    await page.keyboard.insertText("앱에서 저장한 번역")
    await page.keyboard.press("Tab")
    await expect.poll(() => sql.prepare("SELECT target_text FROM segment WHERE id = ?").get(saved!.id)?.target_text).toBe("앱에서 저장한 번역")
    // …and the next still being typed when the app dies
    await expect(editor(typing!.id)).toBeFocused()
    await page.keyboard.insertText("치던 중에 앱이 죽었다")
    await expect.poll(() => sql.prepare("SELECT count(*) n FROM draft WHERE segment_id = ? AND side = 'target'").get(typing!.id)?.n).toBe(1)
    const [server] = await first.serverPids()
    process.kill(first.pid, "SIGKILL")
    await gone(server!, "the server")

    // opened again: another launch, another port, the same book
    const second = await launch({ profile: first.profile, book: first.book })
    running = second
    const reopened = await second.app.firstWindow()
    expect(new URL(reopened.url()).port).not.toBe(new URL(page.url()).port)
    await reopened.locator(`[data-chapter-id="${saved!.chapterId}"] button`).click()
    await expect(target(saved!.id, reopened)).toHaveText("앱에서 저장한 번역")
    await expect(target(typing!.id, reopened)).toHaveText("Not translated")
    const notice = reopened.locator(`[data-segment-id="${typing!.id}"] [data-draft]`)
    await expect(notice).toContainText("Unsaved draft")
    await notice.getByRole("button", { name: "Resume" }).click()
    await expect(editor(typing!.id, reopened)).toBeFocused()
    await expect(editor(typing!.id, reopened)).toHaveText("치던 중에 앱이 죽었다")
    await reopened.keyboard.press("Tab")
    await expect.poll(() => sql.prepare("SELECT target_text FROM segment WHERE id = ?").get(typing!.id)?.target_text).toBe("치던 중에 앱이 죽었다")
    // the book was migrated once, on the first opening; the second found nothing to do
    expect(readdirSync(first.book.backupDir).filter((name) => name.endsWith(".db"))).toHaveLength(1)

    // ⌘Z in the app takes back that last save, and the one before it, and no more
    await leaveEditor(reopened)
    await reopened.locator("header").click()
    await reopened.keyboard.press("ControlOrMeta+z")
    await expect(target(typing!.id, reopened)).toHaveText("Not translated")
    await reopened.keyboard.press("ControlOrMeta+z")
    await expect(target(saved!.id, reopened)).toHaveText("Not translated")
    const floor = Number(sql.prepare("SELECT value FROM meta WHERE key = 'undo_floor'").get()?.value)
    await reopened.keyboard.press("ControlOrMeta+z")
    await reopened.waitForTimeout(300)
    expect({ ...sql.prepare("SELECT count(*) n, sum(undone) undone FROM ops WHERE id <= ?").get(floor) }).toEqual({ n: floor, undone: 0 })
  } finally {
    sql.close()
  }
})

test("the window opens where it was left, as large, in the theme chosen from View ▸ Appearance", async () => {
  const first = await launch()
  running = first
  const page = await first.app.firstWindow()
  await expect(page.locator("[data-chapter-id]").first()).toBeVisible()
  // Playwright draws the page light whatever the app says: here the page hears what Electron tells it, as it does unwatched
  await page.emulateMedia({ colorScheme: null })
  const scheme = (on: typeof page) => on.evaluate(() => getComputedStyle(document.documentElement).colorScheme)
  const placed = { x: 60, y: 80, width: 1000, height: 640 }
  await first.app.evaluate(({ BrowserWindow }, to) => BrowserWindow.getAllWindows()[0]!.setBounds(to), placed)
  // the theme chosen as a person chooses it: the menu's item
  await first.app.evaluate(({ Menu }) => {
    const view = Menu.getApplicationMenu()!.items.find((menu) => menu.label === "View")!
    view.submenu!.items.find((item) => item.label === "Appearance")!.submenu!.items.find((item) => item.label === "Dark")!.click()
  })
  await expect.poll(() => scheme(page)).toBe("dark")
  const kept = join(dirname(first.book.path), "window.json")
  await expect.poll(() => existsSync(kept) && JSON.parse(readFileSync(kept, "utf8")).bounds).toEqual(placed)
  await first.app.close()

  const second = await launch({ profile: first.profile, book: first.book })
  running = second
  const reopened = await second.app.firstWindow()
  await expect(reopened.locator("[data-chapter-id]").first()).toBeVisible()
  await reopened.emulateMedia({ colorScheme: null })
  expect(await second.app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.getBounds())).toEqual(placed)
  expect(await second.app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe("dark")
  await expect.poll(() => scheme(reopened)).toBe("dark")
  const checked = await second.app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()!.items.find((menu) => menu.label === "View")!.submenu!.items.find((item) => item.label === "Appearance")!.submenu!.items.filter((item) => item.checked).map((item) => item.label))
  expect(checked).toEqual(["Dark"])
})

test("a theme chosen in the settings is the window's, as one chosen in the menu is: applied, kept, checked in the menu — and given again by a server started after a crash", async () => {
  const launched = await launch()
  running = launched
  const page = await launched.app.firstWindow()
  await expect(page.locator("[data-chapter-id]").first()).toBeVisible()
  await page.emulateMedia({ colorScheme: null })
  const scheme = () => page.evaluate(() => getComputedStyle(document.documentElement).colorScheme)
  const checked = () => launched.app.evaluate(({ Menu }) =>
    Menu.getApplicationMenu()!.items.find((menu) => menu.label === "View")!.submenu!.items.find((item) => item.label === "Appearance")!.submenu!.items.filter((item) => item.checked).map((item) => item.label))
  const kept = join(dirname(launched.book.path), "window.json")

  await openSettings(page)
  await expect(themeShown(page)).toHaveText("System")
  await chooseTheme(page, "Dark")
  await expect.poll(() => launched.app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe("dark")
  await expect.poll(scheme).toBe("dark")
  await expect.poll(() => existsSync(kept) && JSON.parse(readFileSync(kept, "utf8")).theme).toBe("dark")
  expect(await checked()).toEqual(["Dark"])

  // chosen in the menu, it shows in the settings still open
  await launched.app.evaluate(({ Menu }) => {
    const view = Menu.getApplicationMenu()!.items.find((menu) => menu.label === "View")!
    view.submenu!.items.find((item) => item.label === "Appearance")!.submenu!.items.find((item) => item.label === "Light")!.click()
  })
  await expect(themeShown(page)).toHaveText("Light")
  await expect.poll(scheme).toBe("light")

  // the server started again is told the theme as it is now, not as it was at launch
  const [first] = await launched.serverPids()
  process.kill(first!, "SIGKILL")
  await launched.serverPids(2)
  await openSettings(page)
  await expect(themeShown(page)).toHaveText("Light")
})

test("each place About names is shown in Finder by the shell: the book, its backups, the log — and nowhere else", async () => {
  const launched = await launch()
  running = launched
  const page = await launched.app.firstWindow()
  await expect(page.locator("[data-chapter-id]").first()).toBeVisible()
  // Finder is not opened in a test: what the shell would show is kept instead
  await launched.app.evaluate(({ shell }) => {
    const shown: string[] = []
    ;(globalThis as { shown?: string[] }).shown = shown
    shell.showItemInFolder = (path: string) => { shown.push(`item ${path}`) }
    shell.openPath = async (path: string) => { shown.push(`open ${path}`); return "" }
  })
  await openSettings(page)
  await page.locator("[data-settings-section=about] button").click()
  const about = page.locator("[data-about]")
  for (const what of ["book", "backups", "logs"]) await about.locator(`[data-place=${what}]`).getByRole("button", { name: "Show in Finder" }).click()
  const logFile = await about.locator("[data-place=logs] .font-mono").textContent()
  expect(logFile).toMatch(/\.log$/)
  await expect.poll(() => launched.app.evaluate(() => (globalThis as { shown?: string[] }).shown)).toEqual([
    `item ${launched.book.path}`,
    `open ${launched.book.backupDir}`,
    `item ${logFile}`,
  ])
})

test("laid out as an installed app's, the book is in the home's book folder and the app's own in the home: what was kept beside the book is brought along", async () => {
  const profile = mkdtempSync(join(tmpdir(), "fitz-app-"))
  const home = join(profile, "home")
  const book = await bookCopy(join(home, "book"), "prototype")
  // as an app from before it had a home left it: the window's state beside the book
  const before = JSON.stringify({ bounds: null, maximized: false, fullScreen: false, theme: "dark" })
  writeFileSync(join(home, "book", "window.json"), before)
  const launched = await launch({ profile, book }, home)
  running = launched
  const page = await launched.app.firstWindow()
  await expect(page.locator("[data-chapter-id]").first()).toBeVisible()
  // the book's beside the book, the app's own in the home
  expect(readdirSync(join(home, "book", "backups")).filter((name) => name.endsWith(".db"))).toHaveLength(1)
  expect(existsSync(join(home, "logs", "fitz.log"))).toBe(true)
  expect(JSON.parse(readFileSync(join(home, "window.json"), "utf8")).theme).toBe("dark")
  expect(await launched.app.evaluate(({ nativeTheme }) => nativeTheme.themeSource)).toBe("dark")
  await launched.app.close()
  // where the window was is kept in the home; what lay beside the book is as it was, and is read no more
  expect(JSON.parse(readFileSync(join(home, "window.json"), "utf8")).bounds).not.toBeNull()
  expect(readFileSync(join(home, "book", "window.json"), "utf8")).toBe(before)
})

test("built, the app is two files: the shell starts the server built beside it, and no .ts is run", async () => {
  test.skip(!process.env.FITZ_APP, "only of the built app (pnpm test:app:built)")
  const launched = await launch()
  running = launched
  await expect((await launched.app.firstWindow()).locator("[data-chapter-id]").first()).toBeVisible()
  const [server] = await launched.serverPids()
  const ran = (pid: number) => execFileSync("ps", ["-o", "command=", "-p", String(pid)], { encoding: "utf8" })
  expect(ran(server!)).toContain(join(ROOT, "dist", "server.mjs"))
  expect(ran(launched.pid)).toContain(join(ROOT, "dist", "shell.mjs"))
  expect(ran(server!) + ran(launched.pid)).not.toContain(".ts")
})