// The server as the shell runs it: a real child process, told its settings over the IPC channel, stopped by a
// signal or by the shell going away. Run with the same binary as the tests (node, or Electron as node).
import assert from "node:assert/strict"
import { spawn, type ChildProcess } from "node:child_process"
import { randomUUID } from "node:crypto"
import { copyFileSync, existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { WebSocket } from "ws"

import { PROTOCOL_VERSION } from "../shared/protocol.ts"
import { Ready, ToShell, type ServerConfig } from "../shared/shellChannel.ts"
import { LATEST } from "./migrate.ts"
import { NOTHING_SET } from "./settings.ts"
import { PAGES, bookCopy } from "./testing.ts"

const ROOT = resolve(import.meta.dirname, "..")
const MAIN = join(ROOT, "server/main.ts")
const TOKEN = "s".repeat(48)

describe("the server as a process", () => {
  let dir: string
  let COPY: string
  let backupDir: string
  const config = (more: Partial<ServerConfig> = {}): ServerConfig => ({ port: 0, token: TOKEN, dbPath: COPY, backupDir, pagesDir: PAGES, agentDir: join(dir, "agent"), sessionsDir: join(dir, "sessions"), settingsPath: join(dir, "settings.json"), clientDir: join(ROOT, "app/dist"), ...more })
  const started: ChildProcess[] = []
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "fitz-main-"))
    ;({ path: COPY, backupDir } = await bookCopy(join(dir, "book"), "migrated"))
  })
  after(() => {
    for (const child of started) if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL")
    if (dir) rmSync(dir, { recursive: true, force: true })
  })

  /** The server started; `output` gathers what it prints. With `ipc` it waits to be told its settings. */
  const run = ({ ipc = true, env = {} }: { ipc?: boolean; env?: Record<string, string> } = {}) => {
    const child = spawn(process.execPath, [MAIN], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe", ...(ipc ? ["ipc" as const] : [])] })
    started.push(child)
    const output = { out: "", err: "" }
    child.stdout?.on("data", (d) => { output.out += d })
    child.stderr?.on("data", (d) => { output.err += d })
    const exited = new Promise<number | null>((done) => child.once("exit", (code) => done(code)))
    return { child, output, exited }
  }
  const within = <T>(ms: number, what: string, promise: Promise<T>) =>
    Promise.race([promise, new Promise<never>((_, fail) => setTimeout(() => fail(new Error(`${what}: nothing within ${ms} ms`)), ms).unref())])
  const ready = (child: ChildProcess) =>
    within(10_000, "ready", new Promise<number>((done) => child.once("message", (m) => done(Ready.parse(m).ready.port))))
  const hello = (port: number, token = TOKEN) =>
    fetch(`http://127.0.0.1:${port}/api/hello`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify({ protocol: PROTOCOL_VERSION }) })
  const refusesConnections = (port: number) => assert.rejects(fetch(`http://127.0.0.1:${port}/`), "nothing listens once the server has stopped")

  test("told its settings, it says ready with its port and answers there", async () => {
    const { child, output, exited } = run()
    child.send({ start: config() })
    const message = await within(10_000, "ready", new Promise((done) => child.once("message", done)))
    assert.deepEqual(Object.keys(Ready.parse(message).ready).sort(), ["port", "protocol"])
    const { port, protocol } = Ready.parse(message).ready
    assert.equal(protocol, PROTOCOL_VERSION)
    const reply = await hello(port)
    assert.equal(reply.status, 200)
    assert.equal((await reply.json()).revision, 0)
    assert.equal((await hello(port, "wrong")).status, 401)
    assert.ok(!child.spawnargs.join(" ").includes(TOKEN) && !output.out.includes(TOKEN) && !output.err.includes(TOKEN), "the token is in neither the arguments nor the output")
    child.kill("SIGTERM")
    assert.equal(await within(5000, "exit after SIGTERM", exited), 0)
    await refusesConnections(port)
  })

  test("its live channel says the same boot id, tells of a change made over HTTP, and does not hold up stopping", async () => {
    const { child, exited } = run()
    child.send({ start: config() })
    const port = await ready(child)
    const bootId = (await (await hello(port)).json()).bootId
    const ws = new WebSocket(`ws://127.0.0.1:${port}/live`, { headers: { authorization: `Bearer ${TOKEN}` } })
    const heard: { type: string; bootId?: string; change?: { kind: string; actor: string } }[] = []
    ws.on("message", (data) => heard.push(JSON.parse(String(data))))
    const until = (n: number) => within(3000, `${n} live message(s)`, (async () => { while (heard.length < n) await new Promise((r) => setTimeout(r, 20)) })())
    await until(1)
    assert.deepEqual({ type: heard[0]!.type, bootId: heard[0]!.bootId }, { type: "hello", bootId })

    const api = (name: string, params: unknown) => fetch(`http://127.0.0.1:${port}/api/${name}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(params) }).then((r) => r.json())
    const [chapter] = await api("listChapters", {})
    const [segment] = await api("listSegments", { chapterId: chapter.id })
    await api("updateSegment", { id: segment.id, patch: { verified: !segment.verified }, expectVersion: segment.version })
    await until(2)
    assert.deepEqual({ type: heard[1]!.type, kind: heard[1]!.change?.kind, actor: heard[1]!.change?.actor }, { type: "changed", kind: "do", actor: "translator" })
    await api("undo", {})
    await until(3)
    assert.equal(heard[2]!.change?.kind, "undo")

    const closed = new Promise((done) => ws.once("close", done))
    child.kill("SIGTERM")
    assert.equal(await within(5000, "exit with a live connection open", exited), 0)
    await within(2000, "the connection's end", closed)
  })

  test("a conversation runs through the process: begun and spoken in over the channel, its end kept in the book", async () => {
    const { child, exited } = run()
    // a recording answers: no Claude Code is started
    child.send({ start: config({ claudeRecording: "talk" }) })
    const port = await ready(child)
    const ws = new WebSocket(`ws://127.0.0.1:${port}/live`, { headers: { authorization: `Bearer ${TOKEN}` } })
    const heard: { type: string; convId?: string; message?: { type?: string } }[] = []
    ws.on("message", (data) => heard.push(JSON.parse(String(data))))
    await new Promise((done) => ws.once("open", done))
    ws.send(JSON.stringify({ type: "start", convId: "conv-main" }))
    ws.send(JSON.stringify({ type: "send", convId: "conv-main", text: "첫 장을 읽어 줘.", uuid: randomUUID() }))
    await within(10_000, "the turn's end", (async () => { while (!heard.some((m) => m.type === "message" && m.message?.type === "result")) await new Promise((r) => setTimeout(r, 20)) })())
    assert.equal(heard.find((m) => m.type === "snapshot")?.convId, "conv-main")
    child.kill("SIGTERM")
    assert.equal(await within(5000, "exit with a conversation open", exited), 0)
    const db = new DatabaseSync(COPY, { readOnly: true })
    try {
      const conversation = db.prepare("SELECT session_id FROM agent_conversation WHERE id = 'conv-main'").get()
      assert.match(String(conversation?.session_id), /^[0-9a-f-]{36}$/)
      assert.equal(Number(db.prepare("SELECT count(*) n FROM agent_turn WHERE session_id = ?").get(String(conversation?.session_id))?.n), 1)
    } finally {
      db.close()
    }
  })

  test("a copy of the book a day is taken as it is opened, and again as the server stops, with what was changed", async () => {
    const book = await bookCopy(join(dir, "daily"), "migrated")
    const daily = join(book.backupDir, "daily")
    const { child, output, exited } = run()
    child.send({ start: config({ dbPath: book.path, backupDir: book.backupDir }) })
    const port = await ready(child)
    await within(5000, "the first copy", (async () => { while (!output.out.includes("the day's copy of the book is kept")) await new Promise((r) => setTimeout(r, 20)) })())
    const copies = readdirSync(daily)
    assert.equal(copies.length, 1)
    assert.match(copies[0]!, /^book\.\d{4}-\d{2}-\d{2}\.db$/)

    const api = (name: string, params: unknown) => fetch(`http://127.0.0.1:${port}/api/${name}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(params) }).then((r) => r.json())
    const [chapter] = await api("listChapters", {})
    const [segment] = await api("listSegments", { chapterId: chapter.id })
    await api("updateSegment", { id: segment.id, patch: { verified: !segment.verified }, expectVersion: segment.version })
    child.kill("SIGTERM")
    assert.equal(await within(5000, "exit", exited), 0)

    assert.deepEqual(readdirSync(daily), copies, "the day's copy took the place of the one before it")
    const copy = new DatabaseSync(join(daily, copies[0]!), { readOnly: true })
    try {
      assert.equal(Boolean(Object.values(copy.prepare("SELECT verified FROM segment WHERE id = ?").get(segment.id) ?? {})[0]), !segment.verified)
    } finally {
      copy.close()
    }
  })

  test("told to put a copy back, it does so before the book is opened, keeping the book as it was", async () => {
    const book = await bookCopy(join(dir, "restore"), "migrated")
    const verifiedOf = (id: number) => {
      const db = new DatabaseSync(book.path, { readOnly: true })
      try { return Boolean(Object.values(db.prepare("SELECT verified FROM segment WHERE id = ?").get(id) ?? {})[0]) } finally { db.close() }
    }
    // a first run: its copy is the book before the change made next
    const first = run()
    first.child.send({ start: config({ dbPath: book.path, backupDir: book.backupDir }) })
    const port = await ready(first.child)
    const api = (name: string, params: unknown) => fetch(`http://127.0.0.1:${port}/api/${name}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(params) }).then((r) => r.json())
    await within(5000, "the first copy", (async () => { while (!first.output.out.includes("the day's copy of the book is kept")) await new Promise((r) => setTimeout(r, 20)) })())
    const [copyName] = readdirSync(join(book.backupDir, "daily"))
    const copy = join(dir, "restore", "chosen.db")
    copyFileSync(join(book.backupDir, "daily", copyName!), copy)
    const [chapter] = await api("listChapters", {})
    const [segment] = await api("listSegments", { chapterId: chapter.id })
    await api("updateSegment", { id: segment.id, patch: { verified: !segment.verified }, expectVersion: segment.version })
    first.child.kill("SIGTERM")
    await within(5000, "exit", first.exited)
    assert.equal(verifiedOf(segment.id), !segment.verified)

    // a file that is not a book ends it, saying so, and the book is as it was
    writeFileSync(join(dir, "restore", "junk.db"), "not a book")
    const refused = run()
    refused.child.send({ start: config({ dbPath: book.path, backupDir: book.backupDir }), restore: join(dir, "restore", "junk.db") })
    assert.notEqual(await within(5000, "exit", refused.exited), 0)
    assert.match(refused.output.err, /junk\.db/)
    assert.equal(verifiedOf(segment.id), !segment.verified)

    const again = run()
    again.child.send({ start: config({ dbPath: book.path, backupDir: book.backupDir }), restore: copy })
    assert.equal((await hello(await ready(again.child))).status, 200)
    assert.match(again.output.out, /the book was put back from .*chosen\.db; what it was is kept at .*book\.before-restore\.\d{8}-\d{6}\.db/)
    assert.equal(verifiedOf(segment.id), segment.verified, "the book is the copy")
    const kept = readdirSync(book.backupDir).find((name) => /^book\.before-restore\.\d{8}-\d{6}\.db$/.test(name))!
    const before = new DatabaseSync(join(book.backupDir, kept), { readOnly: true })
    try {
      assert.equal(Boolean(Object.values(before.prepare("SELECT verified FROM segment WHERE id = ?").get(segment.id) ?? {})[0]), !segment.verified, "the book as it was is kept")
    } finally {
      before.close()
    }
    again.child.kill("SIGTERM")
    assert.equal(await within(5000, "exit", again.exited), 0)
  })

  test("asked, it says whether Claude Code is signed in; asked to, it opens the sign-in — in tests, a stand-in", async () => {
    const { child, exited } = run()
    child.send({ start: config({ claudeRecording: "talk", claudeSignedIn: false }) })
    const port = await ready(child)
    const ask = async (name: string) => {
      const res = await fetch(`http://127.0.0.1:${port}/api/${name}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` }, body: "{}" })
      return [res.status, await res.json()]
    }
    assert.deepEqual(await ask("claudeAuth"), [200, { loggedIn: false, method: "none" }])
    assert.deepEqual(await ask("signInToClaude"), [200, null])
    assert.deepEqual(await ask("claudeAuth"), [200, { loggedIn: true, method: "claude.ai" }])
    child.kill("SIGTERM")
    assert.equal(await within(5000, "exit", exited), 0)
  })

  test("the window's theme is the shell's: given to the page as the shell has it, changed when the shell says so, and every page hears it", async () => {
    const { child, exited } = run()
    child.send({ start: config({ theme: "dark" }) })
    const port = await ready(child)
    const ask = async (name: string, params: unknown) => {
      const res = await fetch(`http://127.0.0.1:${port}/api/${name}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(params) })
      return [res.status, await res.json()]
    }
    assert.deepEqual(await ask("getTheme", {}), [200, "dark"])
    const ws = new WebSocket(`ws://127.0.0.1:${port}/live`, { headers: { authorization: `Bearer ${TOKEN}` } })
    const heard: { type: string; theme?: string }[] = []
    ws.on("message", (data) => heard.push(JSON.parse(String(data))))
    await new Promise((done) => ws.once("open", done))

    // the page asks; the server asks the shell, and changes nothing on the page's word alone
    const asked = new Promise((done) => child.once("message", done))
    assert.deepEqual(await ask("setTheme", { theme: "light" }), [200, null])
    assert.deepEqual(ToShell.parse(await within(3000, "the shell asked", asked)), { theme: "light" })
    assert.deepEqual(await ask("getTheme", {}), [200, "dark"])
    assert.equal(heard.filter((m) => m.type === "theme").length, 0)

    // the shell says what it changed to: the server has it, and every page hears it
    child.send({ theme: "light" })
    await within(3000, "the theme heard", (async () => { while (!heard.some((m) => m.type === "theme")) await new Promise((r) => setTimeout(r, 20)) })())
    assert.deepEqual(heard.filter((m) => m.type === "theme"), [{ type: "theme", theme: "light" }])
    assert.deepEqual(await ask("getTheme", {}), [200, "light"])

    // what the shell says that the server does not know is let be: it goes on
    child.send({ theme: "sepia" })
    assert.deepEqual(await ask("getTheme", {}), [200, "light"])
    ws.close()
    child.kill("SIGTERM")
    assert.equal(await within(5000, "exit", exited), 0)
  })

  test("a theme the shell says while the book is still being opened is the one given once it is open", async () => {
    const { child, exited } = run()
    child.send({ start: config({ theme: "system" }) })
    child.send({ theme: "dark" })
    const port = await ready(child)
    const res = await fetch(`http://127.0.0.1:${port}/api/getTheme`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` }, body: "{}" })
    assert.deepEqual([res.status, await res.json()], [200, "dark"])
    child.kill("SIGTERM")
    assert.equal(await within(5000, "exit", exited), 0)
  })

  test("with no theme from the shell there is none to give, and none can be chosen", async () => {
    const { child, exited } = run()
    child.send({ start: config() })
    const port = await ready(child)
    const ask = (name: string, params: unknown) => fetch(`http://127.0.0.1:${port}/api/${name}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(params) })
    const given = await ask("getTheme", {})
    assert.deepEqual([given.status, await given.json()], [200, null])
    assert.equal((await ask("setTheme", { theme: "dark" })).status, 409)
    child.kill("SIGTERM")
    assert.equal(await within(5000, "exit", exited), 0)
  })

  test("it says what this app is and where it keeps the book; asked to show a place in Finder, it asks the shell by name", async () => {
    const { child, exited } = run()
    const logFile = join(dir, "logs", "fitz.log")
    child.send({ start: config({ theme: "system", logFile }) })
    const port = await ready(child)
    const ask = async (name: string, params: unknown) => {
      const res = await fetch(`http://127.0.0.1:${port}/api/${name}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(params) })
      return [res.status, await res.json()]
    }
    const [status, about] = await ask("about", {})
    assert.equal(status, 200)
    assert.deepEqual({ ...about, version: typeof about.version, claudeCode: typeof about.claudeCode }, { version: "string", claudeCode: "string", book: COPY, backups: backupDir, logs: logFile, reveal: true })
    assert.match(about.claudeCode, /^\d+\.\d+\.\d+$/)

    const asked = new Promise((done) => child.once("message", done))
    assert.deepEqual(await ask("reveal", { what: "backups" }), [200, null])
    assert.deepEqual(ToShell.parse(await within(3000, "the shell asked", asked)), { reveal: "backups" })
    // a path is not a name: refused, and the shell is asked nothing
    assert.equal((await ask("reveal", { what: "/etc" }))[0], 400)
    child.kill("SIGTERM")
    assert.equal(await within(5000, "exit", exited), 0)
  })

  test("with no shell, places cannot be shown in Finder, and no log is named", async () => {
    const { child, exited } = run()
    child.send({ start: config() })
    const port = await ready(child)
    const ask = (name: string, params: unknown) => fetch(`http://127.0.0.1:${port}/api/${name}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(params) })
    const about = await (await ask("about", {})).json()
    assert.deepEqual([about.logs, about.reveal], [null, false])
    assert.equal((await ask("reveal", { what: "book" })).status, 409)
    child.kill("SIGTERM")
    assert.equal(await within(5000, "exit", exited), 0)
  })

  test("the app's settings outlive the server: kept by one, they are there for the next", async () => {
    const settingsPath = join(dir, "kept", "settings.json")
    const ask = async (port: number, name: string, params: unknown) => {
      const res = await fetch(`http://127.0.0.1:${port}/api/${name}`, { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${TOKEN}` }, body: JSON.stringify(params) })
      return [res.status, await res.json()]
    }
    const first = run()
    first.child.send({ start: config({ settingsPath }) })
    const port = await ready(first.child)
    assert.deepEqual(await ask(port, "getSettings", {}), [200, NOTHING_SET])
    assert.deepEqual(await ask(port, "saveSettings", { claudeWidth: 512 }), [200, { ...NOTHING_SET, claudeWidth: 512 }])
    // killed outright: what was kept was already whole in its file
    first.child.kill("SIGKILL")
    await within(5000, "exit", first.exited)
    const second = run()
    second.child.send({ start: config({ settingsPath }) })
    assert.deepEqual(await ask(await ready(second.child), "getSettings", {}), [200, { ...NOTHING_SET, claudeWidth: 512 }])
    second.child.kill("SIGTERM")
    assert.equal(await within(5000, "exit", second.exited), 0)
  })

  test("each start has a boot id of its own", async () => {
    const ids: string[] = []
    for (let i = 0; i < 2; i++) {
      const { child, exited } = run()
      child.send({ start: config() })
      ids.push((await (await hello(await ready(child))).json()).bootId)
      child.kill("SIGTERM")
      await within(5000, "exit", exited)
    }
    assert.notEqual(ids[0], ids[1])
  })

  test("it stops when the shell goes away", async () => {
    const { child, exited } = run()
    child.send({ start: config() })
    const port = await ready(child)
    child.disconnect()
    assert.equal(await within(5000, "exit after the channel closed", exited), 0)
    await refusesConnections(port)
  })

  test("it stops when the shell is killed outright", async () => {
    // a stand-in shell: starts the server as the real one does, prints its pid and port, then is killed with no chance to clean up
    const shell = `
      import { spawn } from "node:child_process"
      const server = spawn(process.execPath, [${JSON.stringify(MAIN)}], { stdio: ["ignore", "ignore", "ignore", "ipc"] })
      server.send({ start: ${JSON.stringify(config())} })
      server.once("message", (m) => console.log(JSON.stringify({ pid: server.pid, port: m.ready.port })))
    `
    const parent = spawn(process.execPath, ["--input-type=module", "-e", shell], { stdio: ["ignore", "pipe", "inherit"] })
    started.push(parent)
    const { pid, port } = await within(10_000, "the stand-in shell", new Promise<{ pid: number; port: number }>((done) => {
      let out = ""
      parent.stdout?.on("data", (d) => { out += d; if (out.includes("\n")) done(JSON.parse(out)) })
    }))
    assert.equal((await hello(port)).status, 200)
    parent.kill("SIGKILL")
    const alive = () => { try { process.kill(pid, 0); return true } catch { return false } }
    await within(5000, "the server's exit", (async () => { while (alive()) await new Promise((r) => setTimeout(r, 25)) })())
    await refusesConnections(port)
  })

  test("it stops when the shell goes away before telling it anything", async () => {
    const { child, exited } = run()
    child.disconnect()
    assert.equal(await within(5000, "exit", exited), 0)
  })

  test("a book as the prototype left it is migrated before it is served, with a backup kept", async () => {
    const book = await bookCopy(join(dir, "prototype"), "prototype")
    const version = () => {
      const db = new DatabaseSync(book.path, { readOnly: true })
      try { return [Number(Object.values(db.prepare("PRAGMA user_version").get() ?? {})[0]), Object.values(db.prepare("PRAGMA journal_mode").get() ?? {})[0]] } finally { db.close() }
    }
    assert.deepEqual(version(), [0, "delete"])
    const { child, output, exited } = run()
    child.send({ start: config({ dbPath: book.path, backupDir: book.backupDir }) })
    const port = await ready(child)
    assert.equal((await hello(port)).status, 200)
    assert.deepEqual(version(), [LATEST, "wal"])
    // the migration's backup; beside it the day's copies have a folder of their own
    const kept = () => readdirSync(book.backupDir).filter((name) => name.endsWith(".db"))
    assert.equal(kept().length, 1)
    assert.match(output.out, new RegExp(`book migrated from version 0 to ${LATEST}`))
    child.kill("SIGTERM")
    assert.equal(await within(5000, "exit", exited), 0)

    // started again on the same book: nothing to migrate, no second backup
    const again = run()
    again.child.send({ start: config({ dbPath: book.path, backupDir: book.backupDir }) })
    assert.equal((await hello(await ready(again.child))).status, 200)
    assert.equal(kept().length, 1)
    assert.ok(!again.output.out.includes("migrated"))
    again.child.kill("SIGTERM")
    await within(5000, "exit", again.exited)
  })

  test("a book from a newer fitz ends it, saying so, and the book is not touched", async () => {
    const book = await bookCopy(join(dir, "newer"), "migrated")
    const db = new DatabaseSync(book.path)
    db.exec(`PRAGMA user_version = ${LATEST + 1}`)
    db.close()
    const { child, output, exited } = run()
    child.send({ start: config({ dbPath: book.path, backupDir: book.backupDir }) })
    assert.equal(await within(5000, "exit", exited), 1)
    assert.match(output.err, /newer/)
    assert.equal(readdirSync(book.backupDir).length, 1, "only the backup from when the copy was made")
  })

  test("a database that is not there ends it, saying which", async () => {
    const missing = join(ROOT, "dev-data/no-such-book.db")
    const { child, output, exited } = run()
    child.send({ start: config({ dbPath: missing }) })
    assert.equal(await within(5000, "exit", exited), 1)
    assert.ok(output.err.includes(missing), output.err)
    assert.ok(!existsSync(missing))
  })

  test("settings that are not as the channel says end it", async () => {
    for (const first of [{ start: { ...config(), token: "short" } }, { start: { ...config(), extra: 1 } }, { begin: config() }, "start"]) {
      const { child, output, exited } = run()
      child.send(first)
      assert.equal(await within(5000, "exit", exited), 1, JSON.stringify(first))
      assert.match(output.err, /start/)
    }
  })

  test("a port already taken ends it, saying so", async () => {
    const taken = createServer()
    await new Promise<void>((done) => taken.listen(0, "127.0.0.1", done))
    const { port } = taken.address() as { port: number }
    try {
      const { child, output, exited } = run()
      child.send({ start: config({ port }) })
      assert.equal(await within(5000, "exit", exited), 1)
      assert.ok(output.err.includes(String(port)), output.err)
    } finally {
      await new Promise((done) => taken.close(done))
    }
  })

  test("run by hand, it takes its settings from the environment and prints where it is", async () => {
    const { child, output, exited } = run({ ipc: false, env: { FITZ_DB: COPY, FITZ_BACKUP_DIR: backupDir, FITZ_PORT: "0" } })
    const line = await within(10_000, "the address line", new Promise<string>((done) => {
      const look = () => { const m = /http:\/\/127\.0\.0\.1:\d+\/\?token=\S+/.exec(output.out); if (m) done(m[0]) }
      child.stdout?.on("data", look)
      look()
    }))
    const url = new URL(line)
    const token = url.searchParams.get("token") ?? ""
    assert.ok(token.length >= 32)
    assert.equal((await hello(Number(url.port), token)).status, 200)
    const door = await fetch(line, { redirect: "manual" })
    assert.equal(door.status, 302)
    child.kill("SIGINT")
    assert.equal(await within(5000, "exit after SIGINT", exited), 0)
  })
})
