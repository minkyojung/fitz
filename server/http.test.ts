// The server as a page meets it: over real HTTP on 127.0.0.1, against the development copy of the book.
import assert from "node:assert/strict"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { request, type IncomingHttpHeaders, type Server } from "node:http"
import type { AddressInfo } from "node:net"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { Hello, PRINCIPLES_MAX, PROTOCOL_VERSION, type Note } from "../shared/protocol.ts"
import { openBook, type BookReader } from "./book.ts"
import { openWriter, type Writer } from "./commands.ts"
import { COOKIE, createBookServer } from "./http.ts"
import { openAbout } from "./about.ts"
import { openAppearance } from "./appearance.ts"
import { NOTHING_SET, openSettings } from "./settings.ts"
import { TRANSLATOR_PRINCIPLES } from "./agent/session.ts"
import { stubAccount } from "./agent/stub-session.ts"
import { PAGES, bookCopy, ofTheRealBook } from "./testing.ts"

const TOKEN = "t".repeat(48)
const BOOT = "boot-under-test"

interface Reply { status: number; headers: IncomingHttpHeaders; text: string; json: () => any }
interface Call { method?: string; headers?: Record<string, string>; body?: string | Buffer; auth?: boolean }

describe("the server over HTTP", () => {
  let dir: string
  let book: BookReader
  let writer: Writer
  let server: Server
  let port: number

  /** One request, written out by hand: the path and the Host header go exactly as given. */
  const call = (path: string, { method = "GET", headers = {}, body, auth = true }: Call = {}) =>
    new Promise<Reply>((done, fail) => {
      const req = request(
        { host: "127.0.0.1", port, path, method, headers: { ...(auth ? { authorization: `Bearer ${TOKEN}` } : {}), ...headers } },
        (res) => {
          const chunks: Buffer[] = []
          res.on("data", (c: Buffer) => chunks.push(c))
          res.on("end", () => {
            const text = Buffer.concat(chunks).toString("utf8")
            done({ status: res.statusCode ?? 0, headers: res.headers, text, json: () => JSON.parse(text) })
          })
        },
      )
      req.on("error", fail)
      req.end(body)
    })
  const api = (name: string, params?: unknown, more: Call = {}) =>
    call(`/api/${name}`, { method: "POST", body: params === undefined ? undefined : JSON.stringify(params), ...more, headers: { "content-type": "application/json", ...more.headers } })

  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "fitz-http-"))
    const COPY = (await bookCopy(join(dir, "book"), "migrated")).path
    mkdirSync(join(dir, "client/assets"), { recursive: true })
    writeFileSync(join(dir, "client/index.html"), "<!doctype html><title>fitz</title>")
    writeFileSync(join(dir, "client/assets/app-abc123.js"), "console.log('fitz')")
    writeFileSync(join(dir, "client/assets/style-abc123.css"), "body{}")
    writeFileSync(join(dir, "secret.txt"), "outside the page folder")
    book = openBook(COPY)
    writer = openWriter(COPY)
    server = createBookServer({ book, writer, settings: openSettings(join(dir, "settings.json")), claude: stubAccount(), appearance: openAppearance(null), about: openAbout({ dbPath: "book.db", backupDir: "backups", logFile: null, shell: null }), pagesDir: PAGES, token: TOKEN, clientDir: join(dir, "client"), bootId: BOOT })
    await new Promise<void>((done) => server.listen(0, "127.0.0.1", done))
    port = (server.address() as AddressInfo).port
  })
  after(async () => {
    await new Promise((done) => server?.close(done))
    book?.close()
    writer?.close()
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  test("it listens on 127.0.0.1 only", () => {
    assert.equal((server.address() as AddressInfo).address, "127.0.0.1")
  })

  test("nothing is given without the token", async () => {
    for (const path of ["/", "/assets/app-abc123.js", "/nothing"]) assert.equal((await call(path, { auth: false })).status, 401, path)
    assert.equal((await api("getBook", {}, { auth: false })).status, 401)
    assert.equal((await api("hello", { protocol: PROTOCOL_VERSION }, { auth: false })).status, 401)
    assert.equal((await api("getBook", {}, { auth: false, headers: { authorization: "Bearer wrong" } })).status, 401)
    assert.equal((await api("getBook", {}, { auth: false, headers: { authorization: `Bearer ${TOKEN}x` } })).status, 401)
    assert.equal((await api("getBook", {}, { auth: false, headers: { cookie: `${COOKIE}=wrong` } })).status, 401)
    const refused = await api("getBook", {}, { auth: false })
    assert.ok(!refused.text.includes(TOKEN) && !refused.text.includes("Fish"), "a refusal says nothing of the book or the token")
  })

  test("the token in the first address becomes a cookie, and the address loses it", async () => {
    const wrong = await call("/?token=nope", { auth: false })
    assert.equal(wrong.status, 401)
    assert.equal(wrong.headers["set-cookie"], undefined)

    const door = await call(`/?token=${TOKEN}`, { auth: false })
    assert.equal(door.status, 302)
    assert.equal(door.headers.location, "/")
    const cookie = door.headers["set-cookie"]?.[0] ?? ""
    assert.match(cookie, new RegExp(`^${COOKIE}=${TOKEN};`))
    assert.match(cookie, /HttpOnly/)
    assert.match(cookie, /SameSite=Strict/)
    assert.match(cookie, /Path=\//)

    const signedIn = { auth: false, headers: { cookie: `other=1; ${COOKIE}=${TOKEN}` } }
    assert.equal((await call("/", signedIn)).status, 200)
    assert.equal((await api("getBook", {}, signedIn)).status, 200)
  })

  test("a request for another host or from another origin is refused", async () => {
    const here = `127.0.0.1:${port}`
    assert.equal((await api("getBook", {}, { headers: { host: here } })).status, 200)
    for (const host of ["evil.example", `localhost:${port}`, `evil.example:${port}`, "127.0.0.1", `127.0.0.1:${port + 1}`])
      assert.equal((await api("getBook", {}, { headers: { host } })).status, 403, `host ${host}`)
    assert.equal((await api("getBook", {}, { headers: { origin: `http://${here}` } })).status, 200)
    for (const origin of ["http://evil.example", `http://localhost:${port}`, `https://${here}`, "null"])
      assert.equal((await api("getBook", {}, { headers: { origin } })).status, 403, `origin ${origin}`)
  })

  test("hello gives the boot id and refuses another protocol", async () => {
    const ok = await api("hello", { protocol: PROTOCOL_VERSION })
    assert.equal(ok.status, 200)
    assert.deepEqual(Hello.parse(ok.json()), { protocol: PROTOCOL_VERSION, bootId: BOOT, revision: 0 })
    const other = await api("hello", { protocol: PROTOCOL_VERSION + 1 })
    assert.equal(other.status, 409)
    assert.match(other.json().error, /protocol/)
    assert.equal((await api("hello", {})).status, 400)
    assert.equal((await api("hello", { protocol: "1" })).status, 400)
  })

  test("the three requests answer what the book answers", async () => {
    const got = await api("getBook", {})
    assert.equal(got.status, 200)
    assert.match(got.headers["content-type"] ?? "", /^application\/json; charset=utf-8/)
    assert.equal(got.headers["cache-control"], "no-store")
    assert.deepEqual(got.json(), book.getBook())

    assert.deepEqual((await api("listChapters", {})).json(), book.listChapters())
    assert.deepEqual((await api("listChapters")).json(), book.listChapters(), "no body is no params")
    let paragraphs = 0
    for (const c of book.listChapters()) {
      const segments = (await api("listSegments", { chapterId: c.id })).json()
      assert.deepEqual(segments, book.listSegments(c.id), `chapter ${c.id}`)
      paragraphs += segments.length
    }
    assert.equal(paragraphs, book.listChapters().reduce((n, c) => n + c.segmentCount, 0))
  })

  test("Korean arrives as it is stored", async () => {
    const translated = book.listChapters().find((c) => c.translatedCount > 0)
    assert.ok(translated, "the copy has a translated chapter")
    const sent = (await api("listSegments", { chapterId: translated.id })).json().find((s: { targetText: string | null }) => s.targetText !== null)
    assert.match(sent.targetText, /[가-힣]/)
    assert.equal(sent.targetText, book.listSegments(translated.id).find((s) => s.id === sent.id)?.targetText)
  })

  test("what cannot be answered says why, with the right status", async () => {
    const error = async (reply: Promise<Reply>, status: number) => {
      const r = await reply
      assert.equal(r.status, status, r.text)
      assert.equal(typeof r.json().error, "string")
    }
    await error(api("listSegments", { chapterId: "1" }), 400)
    await error(api("listSegments", {}), 400)
    await error(api("listSegments", { chapterId: 999_999_999 }), 404)
    await error(api("dropEverything", {}), 404)
    await error(api("toString", {}), 404)
    await error(api("", {}), 404)
    await error(call("/api/getBook", { method: "POST", body: "{not json", headers: { "content-type": "application/json" } }), 400)
    await error(call("/api/getBook", { method: "POST", body: "[1]", headers: { "content-type": "application/json" } }), 400)
    await error(call("/api/getBook", { method: "POST", body: "{}", headers: { "content-type": "text/plain" } }), 415)
    await error(call("/api/getBook"), 405)
    await error(call("/api/getBook", { method: "DELETE" }), 405)
    await error(call("/", { method: "POST", body: "{}", headers: { "content-type": "application/json" } }), 405)
    await error(api("getBook", undefined, { body: Buffer.alloc(1_100_000, 0x20) }), 413)
    assert.equal((await api("getBook", {})).status, 200, "the server still answers after refusals")
  })

  test("a paragraph is saved, taken back and done again over HTTP, and the revision says so", async () => {
    const revision = async () => (await api("hello", { protocol: PROTOCOL_VERSION })).json().revision as number
    const chapter = book.listChapters().find((c) => c.translatedCount < c.segmentCount)
    assert.ok(chapter, "the copy has a paragraph not yet translated")
    const was = book.listSegments(chapter.id).find((s) => s.targetDoc === null)!
    const targetDoc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "새로 옮긴 문장" }] }] }
    const start = await revision()

    const saved = await api("updateSegment", { id: was.id, patch: { targetDoc }, expectVersion: was.version })
    assert.equal(saved.status, 200, saved.text)
    assert.equal(saved.json().targetText, "새로 옮긴 문장")
    assert.equal(saved.json().status, "draft")
    assert.ok(saved.json().version > was.version)
    assert.deepEqual((await api("listSegments", { chapterId: chapter.id })).json().find((s: { id: number }) => s.id === was.id), saved.json(), "the reader sees what the writer wrote")
    assert.equal(await revision(), start + 1)

    // the page still holds the old version: its next save is refused, and nothing is written
    const stale = await api("updateSegment", { id: was.id, patch: { status: "final" }, expectVersion: was.version })
    assert.equal(stale.status, 409)
    assert.match(stale.json().error, /changed since it was read/)
    assert.equal((await api("updateSegment", { id: was.id, patch: { status: "final" } })).status, 400, "a save without the version it saw is not taken")
    assert.equal((await api("updateSegment", { id: 999_999_999, patch: { status: "final" }, expectVersion: 0 })).status, 404)
    assert.equal(await revision(), start + 1)

    const undone = await api("undo", {})
    assert.equal(undone.status, 200)
    assert.deepEqual({ name: undone.json().name, segmentIds: undone.json().segmentIds, actor: undone.json().actor }, { name: "updateSegment", segmentIds: [was.id], actor: "translator" })
    assert.equal(book.listSegments(chapter.id).find((s) => s.id === was.id)?.targetDoc, null)
    assert.equal((await api("undo", {})).json(), null, "nothing from before this app is taken back")
    assert.equal((await api("redo", {})).json().name, "updateSegment")
    assert.equal(book.listSegments(chapter.id).find((s) => s.id === was.id)?.targetText, "새로 옮긴 문장")
    assert.equal((await api("redo", {})).json(), null)
    assert.equal(await revision(), start + 3)
    // leave the book as the other tests expect it
    assert.ok((await api("undo", {})).json())
  })

  test("a paragraph is split and merged back over HTTP, each a change that ⌘Z takes back", async () => {
    // a paragraph of a few words, with one after it
    const chapter = book.listChapters().find((c) => c.segmentCount > 2)!
    const all = book.listSegments(chapter.id)
    const at = all.findIndex((s, i) => s.sourceText.includes(" ") && all[i + 1])
    const [first, second] = [all[at], all[at + 1]]
    const offset = first!.sourceText.indexOf(" ") + 1
    const split = await api("splitSegment", { id: first!.id, offset, expectVersion: first!.version })
    assert.equal(split.status, 200, split.text)
    const [head, tail] = split.json()
    assert.equal(`${head.sourceText} ${tail.sourceText}`, first!.sourceText)
    assert.deepEqual(book.listSegments(chapter.id).map((s) => s.id).slice(at, at + 3), [first!.id, tail.id, second!.id])
    assert.equal((await api("splitSegment", { id: first!.id, offset, expectVersion: first!.version })).status, 409)
    assert.equal((await api("splitSegment", { id: first!.id, offset: 0, expectVersion: head.version })).status, 400)
    const merged = await api("mergeWithNext", { id: first!.id, expectVersion: head.version })
    assert.equal(merged.json().sourceText, first!.sourceText)
    assert.equal((await api("mergeWithNext", { id: first!.id })).status, 400, "a merge names the version it saw")
    assert.equal((await api("undo", {})).json().name, "mergeWithNext")
    assert.equal((await api("undo", {})).json().name, "splitSegment")
    assert.deepEqual(book.listSegments(chapter.id)[at]?.sourceText, first!.sourceText)
    assert.equal(book.listSegments(chapter.id).length, chapter.segmentCount)
  })

  test("Claude's changes are listed and taken back over HTTP by their tool calls; a later change of the translator's stands in the way", async () => {
    // two paragraphs not yet translated, in one chapter (the dedication has one paragraph)
    const chapter = book.listChapters().find((c) => c.segmentCount - c.translatedCount >= 2)!
    const [a, b] = book.listSegments(chapter.id).filter((s) => s.targetDoc === null)
    const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
    writer.execute("updateSegment", { id: a!.id, targetDoc: doc("Claude의 하나"), status: "draft" }, { actor: "agent", toolUseId: "toolu_http_a" })
    writer.execute("updateSegment", { id: b!.id, targetDoc: doc("Claude의 둘"), status: "draft" }, { actor: "agent", toolUseId: "toolu_http_b" })
    const listed = await api("agentChanges", { toolUseIds: ["toolu_http_a", "toolu_http_b", "toolu_http_none"] })
    assert.deepEqual(listed.json().map((c: { toolUseId: string; segmentIds: number[]; undone: boolean }) => [c.toolUseId, c.segmentIds, c.undone]), [["toolu_http_a", [a!.id], false], ["toolu_http_b", [b!.id], false]])
    // the translator's ⌘Z is not Claude's: it takes back nothing of these
    assert.equal((await api("undo", {})).json(), null)
    // the translator changes one of them: neither is taken back
    const mine = await api("updateSegment", { id: b!.id, patch: { targetDoc: doc("번역자가 고침") }, expectVersion: book.getSegments([b!.id])[0]!.version })
    assert.equal(mine.status, 200, mine.text)
    const refusedOver = await api("undoAgent", { toolUseIds: ["toolu_http_a", "toolu_http_b"] })
    assert.equal(refusedOver.status, 409)
    assert.match(refusedOver.json().error, new RegExp(`You changed ¶${b!.id} after this`))
    assert.equal(book.getSegments([a!.id])[0]!.targetText, "Claude의 하나")
    // the translator's change taken back, both go
    assert.ok((await api("undo", {})).json())
    const undone = await api("undoAgent", { toolUseIds: ["toolu_http_a", "toolu_http_b"] })
    assert.equal(undone.status, 200, undone.text)
    assert.deepEqual(undone.json().map((c: { segmentIds: number[]; actor: string }) => [c.segmentIds, c.actor]), [[[b!.id], "agent"], [[a!.id], "agent"]])
    assert.deepEqual(book.getSegments([a!.id, b!.id]).map((s) => s.targetDoc), [null, null])
    assert.deepEqual((await api("agentChanges", { toolUseIds: ["toolu_http_a", "toolu_http_b"] })).json().map((c: { undone: boolean }) => c.undone), [true, true])
    assert.equal((await api("undoAgent", { toolUseIds: ["no spaces allowed"] })).status, 400)
  })

  test("the glossary over HTTP: listed, a term added, changed, taken away, each a change that ⌘Z takes back", ofTheRealBook, async () => {
    const list = async () => (await api("listGlossary", {})).json() as { term: string; translation: string; aliases: string; kind: string; mentions: number }[]
    const before = await list()
    assert.ok(before.length > 10)
    const term = "zzq unheard of"
    const added = await api("setGlossaryTerm", { term, translation: "들어 보지 못한", aliases: "", kind: "other", was: null })
    assert.equal(added.status, 200, added.text)
    assert.deepEqual(added.json(), { term, translation: "들어 보지 못한", aliases: "", kind: "other" })
    assert.deepEqual((await list()).find((e) => e.term === term), { ...added.json(), mentions: 0, first: null })
    // another page that saw nothing there, and one that saw something else
    assert.equal((await api("setGlossaryTerm", { term, translation: "다른 것", aliases: "", kind: "other", was: null })).status, 409)
    const { translation, aliases, kind } = added.json()
    const changed = await api("setGlossaryTerm", { term, translation: "금시초문", aliases: "처음 듣는", kind: "other", was: { translation, aliases, kind } })
    assert.equal(changed.status, 200, changed.text)
    const stale = await api("setGlossaryTerm", { term, translation: "늦은 저장", aliases: "", kind: "other", was: { translation, aliases, kind } })
    assert.equal(stale.status, 409)
    assert.match(stale.json().error, /changed since it was read/)
    assert.equal((await api("removeGlossaryTerm", { term, was: { translation, aliases, kind } })).status, 409)
    const removed = await api("removeGlossaryTerm", { term, was: { translation: "금시초문", aliases: "처음 듣는", kind } })
    assert.deepEqual([removed.status, removed.json()], [200, null])
    assert.deepEqual(await list(), before)
    // a term a relation uses stays
    const sql = new DatabaseSync(join(dir, "book/book.db"), { readOnly: true })
    const inRelation = String(sql.prepare("SELECT from_term t FROM relation LIMIT 1").get()?.t)
    sql.close()
    const used = before.find((e) => e.term === inRelation)!
    const kept = await api("removeGlossaryTerm", { term: used.term, was: { translation: used.translation, aliases: used.aliases, kind: used.kind } })
    assert.equal(kept.status, 409)
    assert.match(kept.json().error, /relation/)
    // each was a change: ⌘Z takes them back, newest first
    for (const name of ["removeGlossaryWord", "setGlossaryTerm", "setGlossaryTerm"]) assert.equal((await api("undo", {})).json().name, name)
    assert.deepEqual(await list(), before)
  })

  test("notes over HTTP: listed, added, written, placed, taken away and tied, each a change that ⌘Z takes back", ofTheRealBook, async () => {
    const chapter = book.listChapters().find((c) => book.listNotes(c.id).some((note) => note.kind === "author" && note.body === null && book.getSegments([note.segmentId])[0]!.targetText))!
    const list = async () => (await api("listNotes", { chapterId: chapter.id })).json() as Note[]
    const before = await list()
    const author = before.find((note) => note.kind === "author" && note.body === null && book.getSegments([note.segmentId])[0]!.targetText)!
    const find = async (id: number) => (await list()).find((note) => note.id === id)
    const segment = book.getSegments([author.segmentId])[0]!
    const at = { start: 0, end: segment.targetText!.split(/[\s]/)[0]!.length, expectVersion: segment.version }
    const words = segment.targetText!.slice(0, at.end)

    const added = await api("addNote", { segmentId: segment.id, at, body: "역주" })
    assert.equal(added.status, 200, added.text)
    const { id } = added.json()
    const mine = (await find(id))!
    assert.deepEqual([mine.kind, mine.body, mine.targetAnchor?.exact, mine.linked], ["translator", "역주", words, true])
    assert.equal((await api("addNote", { segmentId: segment.id, at: { ...at, expectVersion: at.expectVersion - 1 }, body: "역주" })).status, 409)

    assert.equal((await api("setNoteBody", { id: author.id, body: "옮긴 주석", was: null })).status, 200)
    assert.equal((await find(author.id))?.body, "옮긴 주석")
    const stale = await api("setNoteBody", { id: author.id, body: "늦은 저장", was: null })
    assert.equal(stale.status, 409)
    assert.match(stale.json().error, /changed since it was read/)
    assert.equal((await api("placeNote", { id: author.id, at, was: author.targetAnchor?.exact ?? null })).status, 200)
    assert.equal((await find(author.id))?.targetAnchor?.exact, words)
    assert.equal((await api("placeNote", { id: author.id, at: null, was: "다른 말" })).status, 409)
    assert.equal((await api("deleteNote", { id: author.id, was: "옮긴 주석" })).status, 400, "an author's note is the book's")
    assert.deepEqual([(await api("deleteNote", { id, was: "역주" })).json(), await find(id)], [null, undefined])

    const [loose] = (await api("listUnlinkedNotes", {})).json() as Note[]
    assert.equal((await api("linkNote", { id: loose!.id, segmentId: segment.id })).status, 200)
    assert.deepEqual([(await find(loose!.id))?.segmentId, (await find(loose!.id))?.linked], [segment.id, true])
    assert.equal((await api("linkNote", { id: loose!.id, segmentId: segment.id })).status, 409, "it is tied now")

    for (const name of ["setNoteAnchor", "deleteNote", "setNote", "setNote", "addNote"]) assert.equal((await api("undo", {})).json().name, name)
    assert.deepEqual(await list(), before)
    assert.equal(book.getSegments([segment.id])[0]!.version, segment.version, "no paragraph changed")
  })

  test("the app's settings are kept over HTTP, in their file, and are no change of the book", async () => {
    const revision = writer.revision()
    assert.deepEqual((await api("getSettings", {})).json(), NOTHING_SET)
    const saved = await api("saveSettings", { claudeWidth: 456 })
    assert.deepEqual([saved.status, saved.json()], [200, { ...NOTHING_SET, claudeWidth: 456 }])
    assert.deepEqual((await api("getSettings", {})).json(), { ...NOTHING_SET, claudeWidth: 456 })
    assert.deepEqual(JSON.parse(readFileSync(join(dir, "settings.json"), "utf8")), { claudeWidth: 456 })
    assert.equal((await api("saveSettings", { claudeWidth: -5 })).status, 400)
    // a view is saved whole or not at all
    assert.equal((await api("saveSettings", { view: { stage: "review", chapterId: 1 } })).status, 400)
    assert.equal(writer.revision(), revision)
  })

  test("the translator's principles are kept in the book over HTTP: none kept, the app's own stand; too long, refused; no change of the book's text", async () => {
    const revision = writer.revision()
    const { standard } = (await api("getPrinciples", {})).json() as { standard: string }
    assert.equal(standard, TRANSLATOR_PRINCIPLES)
    assert.deepEqual((await api("getPrinciples", {})).json(), { text: null, standard })
    const set = await api("setPrinciples", { text: "1. 존댓말로 옮긴다." })
    assert.deepEqual([set.status, set.json()], [200, { text: "1. 존댓말로 옮긴다.", standard }])
    assert.deepEqual((await api("getPrinciples", {})).json(), { text: "1. 존댓말로 옮긴다.", standard })
    assert.equal((await api("setPrinciples", { text: "가".repeat(PRINCIPLES_MAX + 1) })).status, 400)
    assert.deepEqual((await api("getPrinciples", {})).json(), { text: "1. 존댓말로 옮긴다.", standard })
    assert.deepEqual((await api("setPrinciples", { text: null })).json(), { text: null, standard })
    assert.equal(writer.revision(), revision)
  })

  test("a draft is kept and shown with its paragraph, and goes when the translation is saved or it is dropped", async () => {
    const chapter = book.listChapters().find((c) => c.translatedCount < c.segmentCount)!
    const was = book.listSegments(chapter.id).find((s) => s.targetDoc === null)!
    const find = async () => (await api("listSegments", { chapterId: chapter.id })).json().find((s: { id: number }) => s.id === was.id)
    const typed = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "치던 글" }] }] }
    const revision = async () => (await api("hello", { protocol: PROTOCOL_VERSION })).json().revision as number
    const start = await revision()

    const kept = await api("saveDraft", { segmentId: was.id, side: "target", doc: typed, baseVersion: was.version })
    assert.equal(kept.status, 200)
    assert.equal(kept.json(), null)
    const shown = await find()
    assert.deepEqual(shown.drafts.target.doc, typed)
    assert.equal(shown.drafts.target.baseVersion, was.version)
    assert.equal(shown.drafts.source, null)
    assert.match(shown.drafts.target.savedAt, /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/)
    assert.equal(shown.targetDoc, null, "the paragraph itself is as it was")
    assert.equal(shown.version, was.version)
    assert.equal(await revision(), start, "a draft is not a change to the book")

    assert.equal((await api("updateSegment", { id: was.id, patch: { status: "draft" }, expectVersion: was.version })).json().drafts.target.baseVersion, was.version, "a save that leaves the translation alone leaves the draft")
    const saved = await api("updateSegment", { id: was.id, patch: { targetDoc: typed }, expectVersion: (await find()).version })
    assert.equal(saved.json().drafts.target, null)
    assert.equal((await find()).drafts.target, null)

    // the source has a draft of its own, dropped when the source is saved and only then
    const source = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: `${was.sourceText} (fixed)` }] }] }
    await api("saveDraft", { segmentId: was.id, side: "source", doc: source, baseVersion: saved.json().version })
    await api("saveDraft", { segmentId: was.id, side: "target", doc: typed, baseVersion: saved.json().version })
    assert.deepEqual((await find()).drafts.source.doc, source)
    const sourceSaved = (await api("updateSegment", { id: was.id, patch: { sourceDoc: source }, expectVersion: saved.json().version })).json()
    assert.deepEqual({ source: sourceSaved.drafts.source, target: Boolean(sourceSaved.drafts.target) }, { source: null, target: true })
    assert.equal((await find()).drafts.source, null)
    assert.equal((await api("dropDraft", { segmentId: was.id, side: "target" })).status, 200)
    assert.deepEqual((await find()).drafts, { source: null, target: null })
    assert.equal((await api("saveDraft", { segmentId: 999_999_999, side: "target", doc: typed, baseVersion: 0 })).status, 404)
    assert.equal((await api("saveDraft", { segmentId: was.id, side: "target", doc: { type: "doc", content: [] }, baseVersion: 0 })).status, 400)
    assert.equal((await api("saveDraft", { segmentId: was.id, side: "margin", doc: typed, baseVersion: 0 })).status, 400)
    assert.equal((await api("dropDraft", { segmentId: was.id })).status, 400)
    // leave the book as the other tests expect it
    while ((await api("undo", {})).json()) { /* take back this test's saves */ }
  })

  test("a scanned page's picture is given to the page and to nobody else, and nothing but a page", ofTheRealBook, async () => {
    const [first] = book.listPages()
    assert.ok(first)
    const name = first.image.slice("/pages/".length)
    const picture = await call(first.image)
    assert.equal(picture.status, 200)
    assert.equal(picture.headers["content-type"], "image/png")
    assert.equal(picture.headers["cache-control"], "private, max-age=86400")
    assert.equal(Number(picture.headers["content-length"]), readFileSync(join(PAGES, name)).length)
    assert.equal((await call(first.image, { auth: false })).status, 401)
    assert.equal((await call(first.image, { headers: { origin: "http://evil.example" } })).status, 403)
    assert.equal((await call(first.image, { method: "POST" })).status, 405)
    writeFileSync(join(dir, "secret.png"), "not a page")
    for (const path of ["/pages/missing.png", "/pages/", "/pages/../secret.png", "/pages/..%2fsecret.png", "/pages/%2e%2e%2fsecret.png", "/pages/sub/x.png", "/pages/index.html", `/pages/${name}.txt`])
      assert.ok([400, 404].includes((await call(path)).status), path)
  })

  test("the page's files are served, and nothing outside its folder", async () => {
    const index = await call("/")
    assert.equal(index.status, 200)
    assert.equal(index.text, "<!doctype html><title>fitz</title>")
    assert.match(index.headers["content-type"] ?? "", /^text\/html; charset=utf-8/)
    assert.equal(index.headers["cache-control"], "no-cache")
    assert.match(String(index.headers["content-security-policy"]), /default-src 'self'/)
    assert.equal(index.headers["x-content-type-options"], "nosniff")

    const js = await call("/assets/app-abc123.js")
    assert.equal(js.status, 200)
    assert.match(js.headers["content-type"] ?? "", /^text\/javascript/)
    assert.match(js.headers["cache-control"] ?? "", /immutable/)
    assert.match((await call("/assets/style-abc123.css")).headers["content-type"] ?? "", /^text\/css/)

    assert.equal((await call("//secret.txt")).status, 404, "a path with two slashes is a path, not another host")
    assert.equal((await call("http://evil.example/")).status, 400, "an address that is not a path is refused")
    for (const path of ["/missing.js", "/assets", "/assets/", "/../secret.txt", "/..%2fsecret.txt", "/%2e%2e/secret.txt", "/assets/../../secret.txt", "/assets/..%2f..%2fsecret.txt", "//secret.txt", "/%00"]) {
      const r = await call(path)
      assert.ok(r.status === 404 || r.status === 400, `${path} → ${r.status}`)
      assert.ok(!r.text.includes("outside the page folder"), path)
    }
  })
})
