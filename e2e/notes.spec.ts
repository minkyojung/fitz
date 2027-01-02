// A chapter's notes in its translations: each marked where its words are now — a number for an author's, a star for the
// translator's, faint at the end for one not placed or whose words are gone — and not a character added to the text.
import type { Page } from "@playwright/test"

import { notesOf } from "../shared/note-marks.ts"
import type { Note, Segment } from "../shared/protocol.ts"
import { expect, test, ofTheRealBook } from "./server.ts"

/** The marks of each translated paragraph of the chapter, as the screen shows them, in order. */
const marksOnScreen = (page: Page) =>
  page.locator("[data-segment-id]").evaluateAll((rows) =>
    rows.map((row) => ({
      id: Number((row as HTMLElement).dataset.segmentId),
      marks: [...row.querySelectorAll<HTMLElement>("[data-side=target] [data-note-mark]")].map((m) => `${m.dataset.label}${m.dataset.pending !== undefined ? "?" : ""}`),
    })),
  )

/** What the screen should show, by the notes as the server gives them: marks at one place are one mark. */
async function expectedMarks(api: (name: string, params: unknown) => Promise<{ body: unknown }>, chapterId: number) {
  const segments = (await api("listSegments", { chapterId })).body as Segment[]
  const notes = (await api("listNotes", { chapterId })).body as Note[]
  const laid = notesOf(segments.map((s) => ({ id: s.id, target: s.targetDoc })), notes)
  return segments.map((s) => {
    const at = new Map<number, { label: string; pending: boolean }[]>()
    for (const p of laid.get(s.id)!.points) at.set(p.at, [...(at.get(p.at) ?? []), p.value])
    return { id: s.id, marks: [...at.values()].map((ms) => {
      const placed = ms.filter((m) => !m.pending).map((m) => m.label)
      const pending = ms.filter((m) => m.pending).map((m) => m.label)
      return placed.length ? `${placed.join(",")}${pending.length ? `·(${pending.join(",")})` : ""}` : `${pending.join(",")}?`
    }) }
  })
}

test("a chapter's notes are marked in its translations as the book holds them, and the text is the text", async ({ page, door, api, sql }) => {
  ofTheRealBook()
  // the chapter with the most notes placed in its translations
  const chapterId = Number(sql.prepare("SELECT s.chapter_id c FROM note n JOIN segment s ON s.id = n.segment_id WHERE n.tgt_exact IS NOT NULL GROUP BY c ORDER BY count(*) DESC LIMIT 1").get()!.c)
  const expected = await expectedMarks(api, chapterId)
  expect(expected.some((row) => row.marks.length), `chapter ${chapterId} has notes to mark`).toBe(true)

  await page.goto(door)
  await page.locator(`[data-chapter-id="${chapterId}"] button`).click()
  await expect(page.locator("[data-segment-id]")).toHaveCount(expected.length)
  expect(await marksOnScreen(page)).toEqual(expected)

  // the words each placed note is on, shaded as in the source, run together
  const segments = (await api("listSegments", { chapterId })).body as Segment[]
  const notes = (await api("listNotes", { chapterId })).body as Note[]
  const laid = notesOf(segments.map((s) => ({ id: s.id, target: s.targetDoc })), notes)
  const words = segments.map((s) => [...(s.targetText ?? "")].filter((_, i) => laid.get(s.id)!.targetPlaces.some((p) => p.start <= i && i < p.end)).join(""))
  expect(words.some(Boolean)).toBe(true)
  expect(await page.locator("[data-segment-id]").evaluateAll((rows) => rows.map((row) => [...row.querySelectorAll("[data-side=target] [data-note-words]")].map((w) => w.textContent).join("")))).toEqual(words)

  // not a character more: what the screen holds of each translation is its text
  const shown = await page.locator("[data-segment-id]").evaluateAll((rows) => rows.map((row) => [...row.querySelectorAll("[data-side=target] p")].map((p) => p.textContent).join("\n")))
  expect(shown).toEqual(segments.map((s) => s.targetText ?? ""))
})

test("in the source, each author's note is at the words the book's notes quote, under the number it has in the translation; the source is the text", async ({ page, door, api, sql }) => {
  // the chapter with the most author's notes that know their words in the source
  const chapterId = Number(sql.prepare("SELECT s.chapter_id c FROM note n JOIN segment s ON s.id = n.segment_id WHERE n.kind = 'author' AND n.src_exact IS NOT NULL GROUP BY c ORDER BY count(*) DESC LIMIT 1").get()!.c)
  const segments = (await api("listSegments", { chapterId })).body as Segment[]
  const notes = (await api("listNotes", { chapterId })).body as Note[]
  const laid = notesOf(segments.map((s) => ({ id: s.id, source: s.sourceDoc, target: s.targetDoc })), notes)
  // each paragraph's numbers in its source, those at one place one; and its shaded words, run together
  const expected = segments.map((s) => {
    const places = laid.get(s.id)!.sourcePlaces
    const at = new Map<number, string[]>()
    for (const p of places) at.set(p.end, [...(at.get(p.end) ?? []), p.value.label])
    const covered = [...s.sourceText].map((_, i) => places.some((p) => p.start <= i && i < p.end))
    return { id: s.id, marks: [...at.values()].map((labels) => labels.join(",")), words: [...s.sourceText].filter((_, i) => covered[i]).join("") }
  })
  expect(expected.filter((row) => row.marks.length).length, `chapter ${chapterId} has notes in its source`).toBeGreaterThan(1)

  await page.goto(door)
  await page.locator(`[data-chapter-id="${chapterId}"] button`).click()
  await expect(page.locator("[data-segment-id]")).toHaveCount(segments.length)
  const shown = await page.locator("[data-segment-id]").evaluateAll((rows) =>
    rows.map((row) => {
      const source = row.querySelector("[data-side=source]")!
      return {
        id: Number((row as HTMLElement).dataset.segmentId),
        marks: [...source.querySelectorAll<HTMLElement>("[data-note-mark]")].map((m) => m.dataset.label!),
        words: [...source.querySelectorAll("[data-note-words]")].map((w) => w.textContent).join(""),
        text: [...source.querySelectorAll("p")].map((p) => p.textContent).join("\n"),
      }
    }),
  )
  expect(shown.map(({ text: _, ...row }) => row)).toEqual(expected)
  expect(shown.map((row) => row.text)).toEqual(segments.map((s) => s.sourceText))
})

test("a note whose words are gone from a rewritten translation is pending at its end, faint; undone, it is back where it was", async ({ page, door, api, sql }) => {
  ofTheRealBook()
  const placed = sql.prepare("SELECT n.id, n.segment_id, s.chapter_id, n.tgt_exact FROM note n JOIN segment s ON s.id = n.segment_id WHERE n.tgt_exact IS NOT NULL AND n.kind = 'author' AND s.target_doc IS NOT NULL ORDER BY n.id LIMIT 1").get()!
  const segment = ((await api("listSegments", { chapterId: placed.chapter_id })).body as Segment[]).find((s) => s.id === placed.segment_id)!
  await page.goto(door)
  await page.locator(`[data-chapter-id="${placed.chapter_id}"] button`).click()
  const mark = page.locator(`[data-segment-id="${placed.segment_id}"] [data-side=target] [data-note-mark~="${placed.id}"]`)
  await expect(mark).not.toHaveAttribute("data-pending")

  const rewritten = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "다시 쓴 번역." }] }] }
  expect((await api("updateSegment", { id: segment.id, patch: { targetDoc: rewritten }, expectVersion: segment.version })).status).toBe(200)
  await expect(mark).toHaveAttribute("data-pending", "")
  expect(await marksOnScreen(page)).toEqual(await expectedMarks(api, Number(placed.chapter_id)))

  expect((await api("undo", {})).status).toBe(200)
  await expect(mark).not.toHaveAttribute("data-pending")
})

// ── the list of a paragraph's notes, under its translation ──

const noteRow = (page: Page, id: number) => page.locator(`[data-notes] [data-note-id="${id}"]`)
const box = (page: Page, id: number) => noteRow(page, id).locator("textarea")
const bodyOf = (sql: import("node:sqlite").DatabaseSync, id: number) => sql.prepare("SELECT body_target FROM note WHERE id = ?").get(id)?.body_target ?? null
async function openChapterOf(page: Page, door: string, sql: import("node:sqlite").DatabaseSync, noteId: number) {
  const { chapter_id } = sql.prepare("SELECT s.chapter_id FROM note n JOIN segment s ON s.id = n.segment_id WHERE n.id = ?").get(noteId)!
  await page.goto(door)
  await page.locator(`[data-chapter-id="${chapter_id}"] button`).click()
  await noteRow(page, noteId).scrollIntoViewIfNeeded()
}

test("a paragraph's notes are listed under its translation in the order they are marked, each saying where it is", async ({ page, door, api, sql }) => {
  ofTheRealBook()
  const chapterId = Number(sql.prepare("SELECT s.chapter_id c FROM note n JOIN segment s ON s.id = n.segment_id WHERE n.tgt_exact IS NOT NULL GROUP BY c ORDER BY count(*) DESC LIMIT 1").get()!.c)
  const segments = (await api("listSegments", { chapterId })).body as Segment[]
  const laid = notesOf(segments.map((s) => ({ id: s.id, target: s.targetDoc })), (await api("listNotes", { chapterId })).body as Note[])
  await page.goto(door)
  await page.locator(`[data-chapter-id="${chapterId}"] button`).click()
  await expect(page.locator("[data-segment-id]")).toHaveCount(segments.length)
  const listed = await page.locator("[data-segment-id]").evaluateAll((rows) =>
    rows.map((row) => [...row.querySelectorAll<HTMLElement>("[data-notes] [data-note-id]")].map((li) => ({
      id: Number(li.dataset.noteId),
      label: li.querySelector("[data-note-label]")?.textContent,
      place: li.querySelector("[data-note-place]")?.textContent,
      source: li.querySelector("[data-note-source]")?.textContent ?? null,
    }))),
  )
  expect(listed).toEqual(segments.map((s) => laid.get(s.id)!.notes.map((n) => ({
    id: n.note.id,
    label: n.label,
    place: n.at !== null ? `“${n.note.targetAnchor!.exact}”` : n.lost ? "words gone" : "not placed",
    source: n.note.kind === "author" ? n.note.bodySource : null,
  }))))
  // a paragraph without notes has no list
  const bare = segments.find((s) => !laid.get(s.id)!.notes.length)
  if (bare) await expect(page.locator(`[data-segment-id="${bare.id}"] [data-notes]`)).toHaveCount(0)
})

test("an author's note is translated in its box: saved on leaving it and with ⌘Enter, dropped with Escape, taken back with ⌘Z", async ({ page, door, sql }) => {
  const { id } = sql.prepare("SELECT n.id FROM note n JOIN segment s ON s.id = n.segment_id WHERE n.kind = 'author' AND n.body_target IS NULL AND s.target_doc IS NOT NULL ORDER BY n.id LIMIT 1").get()!
  const noteId = Number(id)
  await openChapterOf(page, door, sql, noteId)
  await expect(box(page, noteId)).toHaveValue("")

  await box(page, noteId).click()
  await page.keyboard.insertText("저자 주 번역")
  await page.locator("header").click()
  await expect.poll(() => bodyOf(sql, noteId)).toBe("저자 주 번역")

  await box(page, noteId).click()
  await page.keyboard.press("End")
  await page.keyboard.insertText(", 둘째")
  await page.keyboard.press("ControlOrMeta+Enter")
  await expect.poll(() => bodyOf(sql, noteId)).toBe("저자 주 번역, 둘째")
  await expect(box(page, noteId)).not.toBeFocused()

  await box(page, noteId).click()
  await page.keyboard.insertText(" 버릴 글")
  await page.keyboard.press("Escape")
  await expect(box(page, noteId)).toHaveValue("저자 주 번역, 둘째")
  await expect(box(page, noteId)).not.toBeFocused()
  await page.waitForTimeout(300)
  expect(bodyOf(sql, noteId)).toBe("저자 주 번역, 둘째")

  // ⌘Z outside the box is the book's
  await page.locator("header").click()
  await page.keyboard.press("ControlOrMeta+z")
  await expect(box(page, noteId)).toHaveValue("저자 주 번역")
  await page.keyboard.press("ControlOrMeta+z")
  await expect(box(page, noteId)).toHaveValue("")
  expect(bodyOf(sql, noteId)).toBeNull()
})

test("a translator's note is changed and taken away, and ⌘Z brings it back; it cannot be emptied — it says so", async ({ page, door, sql }) => {
  ofTheRealBook()
  const { id, body_target } = sql.prepare("SELECT n.id, n.body_target FROM note n WHERE n.kind = 'translator' ORDER BY n.id LIMIT 1").get()!
  const noteId = Number(id)
  const was = String(body_target)
  await openChapterOf(page, door, sql, noteId)
  await expect(box(page, noteId)).toHaveValue(was)

  await box(page, noteId).click()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.insertText("고친 역주")
  await page.locator("header").click()
  await expect.poll(() => bodyOf(sql, noteId)).toBe("고친 역주")

  // emptied: not saved, the text it had is back, and why is said
  await box(page, noteId).click()
  await page.keyboard.press("ControlOrMeta+a")
  await page.keyboard.press("Delete")
  await page.locator("header").click()
  await expect(noteRow(page, noteId).locator("[data-note-problem]")).toContainText("can't be empty")
  await expect(box(page, noteId)).toHaveValue("고친 역주")
  expect(bodyOf(sql, noteId)).toBe("고친 역주")

  await noteRow(page, noteId).getByRole("button", { name: "Delete note" }).click()
  await expect(noteRow(page, noteId)).toHaveCount(0)
  await expect.poll(() => sql.prepare("SELECT count(*) n FROM note WHERE id = ?").get(noteId)!.n).toBe(0)

  await page.locator("header").click()
  await page.keyboard.press("ControlOrMeta+z")
  await expect(box(page, noteId)).toHaveValue("고친 역주")
  await page.keyboard.press("ControlOrMeta+z")
  await expect(box(page, noteId)).toHaveValue(was)
  expect(bodyOf(sql, noteId)).toBe(was)
})

test("a note changed elsewhere while it is being written loses nothing: the reason is said, and saving again puts it on top", async ({ page, door, api, sql, complaints }) => {
  const { id } = sql.prepare("SELECT n.id FROM note n JOIN segment s ON s.id = n.segment_id WHERE n.kind = 'author' AND n.body_target IS NULL AND s.target_doc IS NOT NULL ORDER BY n.id DESC LIMIT 1").get()!
  const noteId = Number(id)
  await openChapterOf(page, door, sql, noteId)
  await box(page, noteId).click()
  await page.keyboard.insertText("내 번역")

  // another writer, meanwhile
  expect((await api("setNoteBody", { id: noteId, body: "다른 쪽 번역", was: null })).status).toBe(200)
  await page.waitForTimeout(500)
  await expect(box(page, noteId)).toHaveValue("내 번역")

  await page.locator("header").click()
  await expect(noteRow(page, noteId).locator("[data-note-problem]")).toContainText("다른 쪽 번역")
  await expect(box(page, noteId)).toHaveValue("내 번역")
  expect(bodyOf(sql, noteId)).toBe("다른 쪽 번역")
  // the refusal, as the browser logs it, and nothing else
  expect(complaints).toEqual([expect.stringContaining("409")])
  complaints.length = 0

  await box(page, noteId).click()
  await page.keyboard.press("ControlOrMeta+Enter")
  await expect.poll(() => bodyOf(sql, noteId)).toBe("내 번역")
  await expect(noteRow(page, noteId).locator("[data-note-problem]")).toHaveCount(0)
})

test("the notes of an untranslated paragraph are listed all the same", async ({ page, door, sql }) => {
  ofTheRealBook()
  // #104 was placed in a translation the paragraph no longer has
  await openChapterOf(page, door, sql, 104)
  const { segment_id } = sql.prepare("SELECT segment_id FROM note WHERE id = 104").get()!
  await expect(page.locator(`[data-segment-id="${segment_id}"] [data-side=target]`)).toHaveText("Not translated")
  await expect(noteRow(page, 104).locator("[data-note-place]")).toHaveText("words gone")
  await expect(box(page, 104)).toBeVisible()
})

// ── notes made from words chosen in a translation ──

/** Choose, as a person does (a drag), a word of the paragraph's translation said once in it, in block `block`; or, with
 *  `to`, from a word of `block` to one of block `to`. Returns the word(s), as the screen shows them. */
async function chooseInTranslation(page: Page, segmentId: number, block: number, to?: number) {
  const target = page.locator(`[data-segment-id="${segmentId}"] [data-side=target]`)
  await target.scrollIntoViewIfNeeded()
  const at = await target.evaluate((root, [block, to]) => {
    const whole = root.textContent ?? ""
    const wordIn = (b: number) => {
      const p = root.querySelectorAll("p")[b]!
      const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
        for (const m of node.data.matchAll(/[가-힣]{2,}/g)) {
          if (whole.split(m[0]).length !== 2) continue
          const range = document.createRange()
          range.setStart(node, m.index)
          range.setEnd(node, m.index + m[0].length)
          const r = range.getBoundingClientRect()
          return { word: m[0], left: r.left, right: r.right, y: r.top + r.height / 2 }
        }
      }
      return null
    }
    return { from: wordIn(block), to: to === undefined ? null : wordIn(to) }
  }, [block, to] as const)
  expect(at.from, "a word said once in the block").not.toBeNull()
  const end = at.to ?? at.from!
  await page.mouse.move(at.from!.left + 1, at.from!.y)
  await page.mouse.down()
  await page.mouse.move(end.right - 1, end.y, { steps: 6 })
  await page.mouse.up()
  return { word: at.from!.word, last: end.word }
}
const notesOfSegment = (sql: import("node:sqlite").DatabaseSync, segmentId: number) =>
  sql.prepare("SELECT id, kind, tgt_exact exact, tgt_start start, body_target body FROM note WHERE segment_id = ? ORDER BY id").all(segmentId).map((r) => ({ ...r }))
const multiBlock = (sql: import("node:sqlite").DatabaseSync) =>
  sql.prepare("SELECT id, chapter_id, target_text FROM segment WHERE target_doc IS NOT NULL AND target_text LIKE '%' || char(10) || '%' ORDER BY id LIMIT 1").get()!

test("words chosen in a translation take a translator's note, written in the bar: placed exactly there, marked, listed; ⌘Z takes it away", async ({ page, door, sql }) => {
  ofTheRealBook()
  const s = multiBlock(sql)
  const segmentId = Number(s.id)
  const before = notesOfSegment(sql, segmentId)
  await page.goto(door)
  await page.locator(`[data-chapter-id="${s.chapter_id}"] button`).click()
  // in the second block: the offsets count the break between blocks
  const { word } = await chooseInTranslation(page, segmentId, 1)
  const bar = page.locator("[data-selection-bar]")
  await bar.getByRole("button", { name: "Translator's note" }).click()
  const box = bar.getByRole("textbox", { name: "New translator's note" })
  await expect(box).toBeFocused()
  await page.keyboard.insertText("새 역주")
  await page.keyboard.press("ControlOrMeta+Enter")
  await expect(bar).toHaveCount(0)

  await expect.poll(() => notesOfSegment(sql, segmentId).length).toBe(before.length + 1)
  const made = notesOfSegment(sql, segmentId).at(-1)!
  const text = String(s.target_text)
  expect(made).toEqual({ id: made.id, kind: "translator", exact: word, start: text.indexOf(word), body: "새 역주" })
  await expect(page.locator(`[data-segment-id="${segmentId}"] [data-side=target] [data-note-mark~="${made.id}"]`)).toHaveAttribute("data-label", /\*/)
  await expect(noteRow(page, Number(made.id)).locator("[data-note-place]")).toHaveText(`“${word}”`)

  await page.locator("header").click()
  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(() => notesOfSegment(sql, segmentId)).toEqual(before)
})

test("an author's note not placed is placed at words chosen in its paragraph's translation; ⌘Z takes it back", async ({ page, door, sql }) => {
  const n = sql.prepare("SELECT n.id, n.segment_id, s.chapter_id FROM note n JOIN segment s ON s.id = n.segment_id WHERE n.kind = 'author' AND n.tgt_exact IS NULL AND s.target_doc IS NOT NULL ORDER BY n.id LIMIT 1").get()!
  const [noteId, segmentId] = [Number(n.id), Number(n.segment_id)]
  await page.goto(door)
  await page.locator(`[data-chapter-id="${n.chapter_id}"] button`).click()
  const label = await noteRow(page, noteId).locator("[data-note-label]").textContent()
  const mark = page.locator(`[data-segment-id="${segmentId}"] [data-side=target] [data-note-mark~="${noteId}"]`)
  await expect(mark).toHaveAttribute("data-pending", "")

  const { word } = await chooseInTranslation(page, segmentId, 0)
  await page.locator("[data-selection-bar]").getByRole("button", { name: `Place note ${label}` }).click()
  const text = String(sql.prepare("SELECT target_text FROM segment WHERE id = ?").get(segmentId)!.target_text)
  await expect.poll(() => sql.prepare("SELECT tgt_exact e, tgt_start s FROM note WHERE id = ?").get(noteId)).toEqual({ e: word, s: text.indexOf(word) })
  await expect(mark).not.toHaveAttribute("data-pending")

  await page.locator("header").click()
  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(() => sql.prepare("SELECT tgt_exact e FROM note WHERE id = ?").get(noteId)!.e).toBeNull()
  await expect(mark).toHaveAttribute("data-pending", "")
})

test("a paragraph changed since its words were chosen takes no note: it says so, and nothing is saved", async ({ page, door, api, sql, complaints }) => {
  ofTheRealBook()
  const s = multiBlock(sql)
  const segmentId = Number(s.id)
  const before = notesOfSegment(sql, segmentId)
  await page.goto(door)
  await page.locator(`[data-chapter-id="${s.chapter_id}"] button`).click()
  await chooseInTranslation(page, segmentId, 0)
  const bar = page.locator("[data-selection-bar]")
  await bar.getByRole("button", { name: "Translator's note" }).click()
  await page.keyboard.insertText("늦은 역주")

  // meanwhile another writer changes the paragraph
  const now = ((await api("listSegments", { chapterId: Number(s.chapter_id) })).body as Segment[]).find((x) => x.id === segmentId)!
  expect((await api("updateSegment", { id: segmentId, patch: { verified: !now.verified }, expectVersion: now.version })).status).toBe(200)

  await bar.getByRole("button", { name: "Add note" }).click()
  await expect(page.locator("[data-sonner-toast]")).toContainText("changed")
  expect(notesOfSegment(sql, segmentId)).toEqual(before)
  expect(complaints).toEqual([expect.stringContaining("409")])
  complaints.length = 0
  expect((await api("undo", {})).status).toBe(200)
})

test("words chosen across two blocks of a translation offer no note; Escape while one is written saves nothing", async ({ page, door, sql }) => {
  ofTheRealBook()
  const s = multiBlock(sql)
  const segmentId = Number(s.id)
  const before = notesOfSegment(sql, segmentId)
  await page.goto(door)
  await page.locator(`[data-chapter-id="${s.chapter_id}"] button`).click()

  await chooseInTranslation(page, segmentId, 0, 1)
  expect(await page.evaluate(() => window.getSelection()?.toString().length)).toBeGreaterThan(0)
  // nothing to offer: no bar at all, not an empty one
  await page.waitForTimeout(100)
  await expect(page.locator("[data-selection-bar]")).toHaveCount(0)
  await page.evaluate(() => window.getSelection()?.removeAllRanges())

  await chooseInTranslation(page, segmentId, 1)
  const bar = page.locator("[data-selection-bar]")
  await bar.getByRole("button", { name: "Translator's note" }).click()
  await page.keyboard.insertText("버릴 역주")
  await page.keyboard.press("Escape")
  await expect(bar).toHaveCount(0)
  await page.waitForTimeout(300)
  expect(notesOfSegment(sql, segmentId)).toEqual(before)
})

// ── the bar goes by the words chosen, not by where the mouse is let go ──

/** Where, on the screen, the first word of block `block` of the paragraph's translation begins; where it is in the
 *  translation's text (its blocks joined by a line break); the block's words from it on; and the block's box. */
async function wordAndBlock(page: Page, segmentId: number, block: number) {
  const target = page.locator(`[data-segment-id="${segmentId}"] [data-side=target]`)
  await target.scrollIntoViewIfNeeded()
  return target.evaluate((root, block) => {
    const blocks = [...root.querySelectorAll("p")]
    const p = blocks[block]!
    const box = p.getBoundingClientRect()
    const text = p.textContent ?? ""
    const lead = blocks.slice(0, block).reduce((n, b) => n + (b.textContent?.length ?? 0) + 1, 0)
    const walker = document.createTreeWalker(p, NodeFilter.SHOW_TEXT)
    let before = 0
    for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
      const m = /[가-힣]{2,}/.exec(node.data)
      if (m) {
        const range = document.createRange()
        range.setStart(node, m.index)
        range.setEnd(node, m.index + m[0].length)
        const r = range.getBoundingClientRect()
        return { x: r.left + 1, y: r.top + r.height / 2, at: lead + before + m.index, rest: text.slice(before + m.index).trim(), block: { left: box.left, right: box.right, top: box.top, bottom: box.bottom } }
      }
      before += node.data.length
    }
    throw new Error("no word in the block")
  }, block)
}

/** Press at `from`, drag to `to`, let go: as a person does. */
async function drag(page: Page, from: { x: number; y: number }, to: { x: number; y: number }) {
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(to.x, to.y, { steps: 8 })
  await page.mouse.up()
}

/** A translator's note written in the bar at what is chosen: the note the book then holds. */
async function noteAtChoice(page: Page, sql: import("node:sqlite").DatabaseSync, segmentId: number, body: string) {
  const before = notesOfSegment(sql, segmentId).length
  const bar = page.locator("[data-selection-bar]")
  await bar.getByRole("button", { name: "Translator's note" }).click()
  await page.keyboard.insertText(body)
  await page.keyboard.press("ControlOrMeta+Enter")
  await expect.poll(() => notesOfSegment(sql, segmentId).length).toBe(before + 1)
  return notesOfSegment(sql, segmentId).at(-1)!
}

test("words dragged to the end of a block and let go past it — below the paragraph, or in the space before the next block — take a note at those words", async ({ page, door, sql }) => {
  ofTheRealBook()
  const s = multiBlock(sql)
  const segmentId = Number(s.id)
  await page.goto(door)
  await page.locator(`[data-chapter-id="${s.chapter_id}"] button`).click()
  const blocks = page.locator(`[data-segment-id="${segmentId}"] [data-side=target] p`)
  await expect(blocks.first()).toBeVisible()

  // the last block, let go a little under it, where the paragraph's notes are listed
  const last = await wordAndBlock(page, segmentId, (await blocks.count()) - 1)
  await drag(page, last, { x: last.block.right - 4, y: last.block.bottom + 10 })
  const below = await noteAtChoice(page, sql, segmentId, "아래에서 놓음")
  expect({ exact: below.exact, start: below.start }).toEqual({ exact: last.rest, start: last.at })

  // the first block, let go in the space between it and the next
  const first = await wordAndBlock(page, segmentId, 0)
  const next = await wordAndBlock(page, segmentId, 1)
  await drag(page, first, { x: first.block.right - 4, y: (first.block.bottom + next.block.top) / 2 })
  const between = await noteAtChoice(page, sql, segmentId, "사이에서 놓음")
  expect({ exact: between.exact, start: between.start }).toEqual({ exact: first.rest, start: first.at })

  await page.locator("header").click()
  await page.keyboard.press("ControlOrMeta+z")
  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(() => notesOfSegment(sql, segmentId).filter((n) => n.body === "아래에서 놓음" || n.body === "사이에서 놓음")).toEqual([])
})

test("words chosen while a memo is being written in the bar bring the bar over them; words grown with the keys are the words a note takes", async ({ page, door, sql }) => {
  ofTheRealBook()
  const s = multiBlock(sql)
  const segmentId = Number(s.id)
  const text = String(s.target_text)
  await page.goto(door)
  await page.locator(`[data-chapter-id="${s.chapter_id}"] button`).click()
  const bar = page.locator("[data-selection-bar]")

  // a memo begun at one word, then other words dragged over: the bar is theirs
  await chooseInTranslation(page, segmentId, 0)
  await bar.getByRole("button", { name: "Memo" }).click()
  await expect(bar.locator("[data-memo-form]")).toBeVisible()
  const { word } = await chooseInTranslation(page, segmentId, 1)
  await expect(bar.getByRole("button", { name: "Translator's note" })).toBeVisible()
  expect(await page.evaluate(() => window.getSelection()?.toString())).toBe(word)

  // grown by two characters with the keys: the note is at all of them
  await page.keyboard.press("Shift+ArrowRight")
  await page.keyboard.press("Shift+ArrowRight")
  const grown = await page.evaluate(() => window.getSelection()!.toString())
  expect(grown.length).toBe(word.length + 2)
  const made = await noteAtChoice(page, sql, segmentId, "키로 늘림")
  expect({ exact: made.exact, start: made.start }).toEqual({ exact: grown.trim(), start: text.indexOf(word) })

  await page.locator("header").click()
  await page.keyboard.press("ControlOrMeta+z")
  await expect.poll(() => notesOfSegment(sql, segmentId).some((n) => n.body === "키로 늘림")).toBe(false)
})

// ── what is written and not yet saved (docs/view-state.md §3.3) ──

/** An author's note of a translated paragraph, not yet translated, that the tests above do not write in. */
const untranslatedNote = (sql: import("node:sqlite").DatabaseSync, skip: number) =>
  Number(sql.prepare("SELECT n.id FROM note n JOIN segment s ON s.id = n.segment_id WHERE n.kind = 'author' AND n.body_target IS NULL AND s.target_doc IS NOT NULL ORDER BY n.id LIMIT 1 OFFSET ?").get(skip)!.id)

test("a note written and not saved is there after a reload, said unsaved: saved from there, or let go", async ({ page, door, sql }) => {
  ofTheRealBook()
  const noteId = untranslatedNote(sql, 3)
  const unsaved = noteRow(page, noteId).locator("[data-draft]")
  await openChapterOf(page, door, sql, noteId)
  await box(page, noteId).click()
  await page.keyboard.insertText("쓰다 만 번역")
  // loaded again at once: kept as the page goes
  await page.reload()
  await noteRow(page, noteId).scrollIntoViewIfNeeded()
  await expect(box(page, noteId)).toHaveValue("쓰다 만 번역")
  await expect(unsaved).toContainText("Unsaved draft")
  expect(bodyOf(sql, noteId)).toBeNull()

  await unsaved.getByRole("button", { name: "Save" }).click()
  await expect.poll(() => bodyOf(sql, noteId)).toBe("쓰다 만 번역")
  await expect(unsaved).toHaveCount(0)
  await page.reload()
  await expect(box(page, noteId)).toHaveValue("쓰다 만 번역")
  await expect(unsaved).toHaveCount(0)

  await box(page, noteId).click()
  await page.keyboard.press("End")
  await page.keyboard.insertText(", 버릴 글")
  await page.reload()
  await expect(box(page, noteId)).toHaveValue("쓰다 만 번역, 버릴 글")
  await unsaved.getByRole("button", { name: "Discard" }).click()
  await expect(box(page, noteId)).toHaveValue("쓰다 만 번역")
  await page.reload()
  await expect(box(page, noteId)).toHaveValue("쓰다 만 번역")
  await expect(unsaved).toHaveCount(0)
  expect(bodyOf(sql, noteId)).toBe("쓰다 만 번역")
})

test("a note written before a reload is saved on top of what it said then: changed elsewhere meanwhile, the reason is said", async ({ page, door, api, sql, complaints }) => {
  ofTheRealBook()
  const noteId = untranslatedNote(sql, 4)
  await openChapterOf(page, door, sql, noteId)
  await box(page, noteId).click()
  await page.keyboard.insertText("내 번역")
  await page.reload()
  expect((await api("setNoteBody", { id: noteId, body: "다른 쪽 번역", was: null })).status).toBe(200)
  await noteRow(page, noteId).locator("[data-draft]").getByRole("button", { name: "Save" }).click()
  await expect(noteRow(page, noteId).locator("[data-note-problem]")).toContainText("다른 쪽 번역")
  await expect(box(page, noteId)).toHaveValue("내 번역")
  expect(bodyOf(sql, noteId)).toBe("다른 쪽 번역")
  expect(complaints).toEqual([expect.stringContaining("409")])
  complaints.length = 0
})

test("a translator's note written in the bar and not added waits under its paragraph — after a reload, or a press elsewhere — to be added or let go", async ({ page, door, api, sql }) => {
  ofTheRealBook()
  const s = multiBlock(sql)
  const segmentId = Number(s.id)
  const before = notesOfSegment(sql, segmentId)
  const waiting = page.locator(`[data-segment-id="${segmentId}"] [data-new-note-draft]`)
  await page.goto(door)
  await page.locator(`[data-chapter-id="${s.chapter_id}"] button`).click()

  // Escape lets it go
  await chooseInTranslation(page, segmentId, 1)
  const bar = page.locator("[data-selection-bar]")
  await bar.getByRole("button", { name: "Translator's note" }).click()
  await page.keyboard.insertText("버릴 역주")
  await page.keyboard.press("Escape")
  await expect(bar).toHaveCount(0)
  await expect(waiting).toHaveCount(0)
  await page.reload()
  await page.locator(`[data-segment-id="${segmentId}"]`).scrollIntoViewIfNeeded()
  await expect(waiting).toHaveCount(0)

  // a press elsewhere does not: it waits under the paragraph, and after a reload
  const { word } = await chooseInTranslation(page, segmentId, 1)
  await bar.getByRole("button", { name: "Translator's note" }).click()
  await expect(waiting).toHaveCount(0)
  await page.keyboard.insertText("다시 열 역주")
  await page.locator("header").click()
  await expect(bar).toHaveCount(0)
  await expect(waiting).toContainText(`“${word}”`)
  await expect(waiting.getByRole("textbox")).toHaveValue("다시 열 역주")
  await page.reload()
  await expect(waiting.getByRole("textbox")).toHaveValue("다시 열 역주")
  await expect(waiting).toContainText("Unsaved draft")
  expect(notesOfSegment(sql, segmentId)).toEqual(before)

  await waiting.getByRole("button", { name: "Add note" }).click()
  await expect.poll(() => notesOfSegment(sql, segmentId).length).toBe(before.length + 1)
  expect(notesOfSegment(sql, segmentId).at(-1)).toMatchObject({ kind: "translator", exact: word, body: "다시 열 역주" })
  await expect(waiting).toHaveCount(0)
  await page.reload()
  await expect(page.locator(`[data-segment-id="${segmentId}"]`)).toBeVisible()
  await expect(waiting).toHaveCount(0)
  expect((await api("undo", {})).status).toBe(200)
  await expect.poll(() => notesOfSegment(sql, segmentId)).toEqual(before)
})
