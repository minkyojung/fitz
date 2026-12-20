// Record a real conversation with Claude Code, for the tests to replay: every message the SDK gives, one a line, and
// the conversation as the SDK reads it back from Claude Code's file. Run by hand — it spends from the person's plan:
//
//   node server/agent/record.ts <scenario>        (talk | stop | write | refuse | edit | check | leave | term | note | place | compact | web | nologin)
//
// nologin is run with CLAUDE_CONFIG_DIR set to an empty folder: signed in to nothing, it spends nothing.
//
// It talks about the fixture book (invented text), in a working folder of its own, on the cheapest model, and removes
// the conversation's file when it is done. Paths of this machine are written out of what it keeps.
import { mkdtempSync, realpathSync, rmdirSync, rmSync, writeFileSync } from "node:fs"
import { homedir, tmpdir } from "node:os"
import { join, resolve } from "node:path"

import { deleteSession, getSessionMessages, type SDKMessage } from "@anthropic-ai/claude-agent-sdk"

import { DatabaseSync } from "node:sqlite"

import { WRITE_TOOLS, type Place } from "../../shared/live-protocol.ts"
import { openBook } from "../book.ts"
import { openWriter } from "../commands.ts"
import { checkTranslations, reasonFor } from "./checks.ts"
import { fixtureBook } from "./fixture-book.ts"
import { permission } from "./host.ts"
import { describePlace } from "./place.ts"
import { openSession } from "./session.ts"

const SCENARIOS: Record<string, { says: string[]; places?: Place[]; stopAt?: (message: SDKMessage) => boolean; answer?: "allow" | "deny"; checks?: boolean }> = {
  // two turns, the first with tool calls
  talk: { says: ["이 책의 첫 장을 읽고, 세 번째 단락(¶3)이 무슨 내용인지 한 문장으로 말해 줘.", "고마워. 그 단락에서 번역하기 가장 까다로운 표현 하나만 짚어 줘."] },
  // a turn stopped while the answer is being written
  // two turns, each writing one paragraph's translation, which the translator allows
  write: { says: ["세 번째 단락(¶3)을 한국어로 옮겨서 번역문으로 넣어 줘.", "좋아. ¶4도 옮겨서 넣어 줘."], answer: "allow" },
  // some words of a translation changed, which the translator allows
  edit: { says: ["¶2의 번역에서 '등불'을 '가로등'으로만 바꿔 줘. 다른 곳은 그대로 두고."], answer: "allow" },
  // a translation without the glossary's form, sent back when the turn would end, and put right in the same turn
  check: { says: ["용어집은 보지 말고, ¶5를 한국어로 옮겨서 번역문으로 바로 넣어 줘."], answer: "allow", checks: true },
  // the same, but the wording is the translator's: sent back, Claude leaves it and says why
  leave: { says: ["¶5를 옮겨서 번역문으로 넣어 줘. inspector는 꼭 '조사원'이라고 옮겨 줘. 내가 그렇게 정했어."], answer: "allow", checks: true },
  // a write the translator declines
  refuse: { says: ["다섯 번째 단락(¶5)을 한국어로 옮겨서 번역문으로 넣어 줘."], answer: "deny" },
  stop: { says: ["첫 장의 단락을 모두 읽고, 각 단락을 세 문장씩 아주 자세히 설명해 줘."], stopAt: (m) => m.type === "stream_event" && JSON.stringify(m).includes("text_delta") },
  // a glossary term's agreed form changed, which the translator allows
  term: { says: ["용어집에서 inspector의 확정 표기를 '감독관'으로 바꿔 줘."], answer: "allow" },
  // an author's note translated, and a translator's note added, which the translator allows
  note: { says: ["¶2를 읽고, 거기 달린 저자 주를 한국어로 옮겨서 넣어 줘. 그리고 ¶2 번역문의 '등불'에 '이 시절 부두의 등불은 가스등이었다.'라는 역주도 달아 줘."], answer: "allow" },
  // two messages that say "this", each with a note of where the translator is: at a paragraph with no translation
  // yet, then at words chosen in another's source
  place: {
    says: ["이거 무슨 뜻인지 한 문장으로 말해 줘.", "그럼 이건?"],
    places: [
      { chapterId: 1, onScreen: [1, 5], at: { segmentId: 3, side: "target", words: null } },
      { chapterId: 1, onScreen: [1, 5], at: { segmentId: 5, side: "source", words: "the inspector finally came" } },
    ],
  },
  // a conversation compacted between two questions (Claude Code's own /compact), and asked after what came before it
  compact: { says: ["이 책의 첫 장을 읽고, 세 번째 단락(¶3)이 무슨 내용인지 한 문장으로 말해 줘.", "/compact", "앞에서 내가 물어본 단락이 몇 번이었지?"] },
  // a search of the web and a page read, each used unasked (the translator's answer is not asked for them)
  web: { says: ["먼저 웹 검색으로 Arthur Conan Doyle의 영문 위키백과 문서 주소를 찾아. 그다음 그 문서를 열어 읽고, 그가 태어난 해와 도시를 한 줄로 말해 줘."], answer: "allow" },
  // Claude Code signed in to nothing: what it says in place of an answer
  nologin: { says: ["이 책의 제목이 뭐야?"] },
}

const name = process.argv[2] ?? ""
const scenario = SCENARIOS[name]
if (!scenario) {
  console.error(`usage: node server/agent/record.ts <${Object.keys(SCENARIOS).join(" | ")}>`)
  process.exit(2)
}

const work = mkdtempSync(join(tmpdir(), "fitz-record-"))
const cwd = join(work, "cwd")
const fixtures = resolve(import.meta.dirname, "fixtures")
/** This machine's paths, written out. */
const scrub = (text: string) => text.replaceAll(work, "/work").replaceAll(homedir(), "/home")

const bookPath = await fixtureBook(join(work, "book.db"))
const book = openBook(bookPath)
const writer = openWriter(bookPath)
/** The tool calls the translator was asked about, by the id Claude Code gave each. */
const asked: string[] = []
/** The translations Claude wrote this turn, as they were before; and whether it wrote since it was last sent back. */
const before = new Map<number, string>()
let rewrote = false
const session = openSession({
  cwd, book, writer, model: "claude-haiku-5-5", effort: "low",
  wrote: (id, was) => {
    if (!before.has(id)) before.set(id, was)
    rewrote = true
  },
  ...(scenario.checks && {
    stop: () => {
      const failures = checkTranslations(book, before)
      const back = failures.length > 0 && rewrote
      console.log("stop:", JSON.stringify({ failures, sentBack: back }))
      rewrote = false
      return back ? reasonFor(failures) : null
    },
  }),
  // the note of where the translator is, made as the server makes it, for the message it goes with
  ...(scenario.places && {
    context: (prompt: string) => {
      const note = describePlace(book, scenario.places![scenario.says.indexOf(prompt)]!)
      console.log("context:", JSON.stringify({ prompt, note }))
      return note
    },
  }),
  // the translator's answer is the scenario's, given at once
  ask: async (toolName, input, options) => {
    const { signal: _signal, ...said } = options
    console.log("asked:", JSON.stringify({ toolName, input, options: said }))
    asked.push(String((options as { toolUseID?: string }).toolUseID))
    return permission(scenario.answer ?? "deny", input)
  },
})
const lines: string[] = []
let sessionId: string | undefined
let turn = 0
let stopped = false

session.send(scenario.says[0]!)
for await (const message of session.messages) {
  // how much of the person's plan is used is theirs, and nothing the tests need
  if ((message.type as string) !== "rate_limit_event") lines.push(scrub(JSON.stringify(message)))
  if (message.type === "system" && message.subtype === "init") {
    sessionId = message.session_id
    const m = message as unknown as Record<string, unknown>
    console.log("init:", JSON.stringify({ model: m.model, tools: m.tools, mcp_servers: m.mcp_servers, skills: m.skills, slash_commands: (m.slash_commands as unknown[] | undefined)?.length, agents: m.agents, plugins: m.plugins, permissionMode: m.permissionMode, apiKeySource: m.apiKeySource, claude_code_version: m.claude_code_version }))
  }
  if (!stopped && scenario.stopAt?.(message)) {
    stopped = true
    await session.interrupt()
  }
  if (message.type === "result") {
    const m = message as unknown as Record<string, unknown>
    console.log("result:", JSON.stringify({ subtype: m.subtype, is_error: m.is_error, terminal_reason: m.terminal_reason, num_turns: m.num_turns, duration_ms: m.duration_ms, total_cost_usd: m.total_cost_usd, user_message_uuid: m.user_message_uuid }))
    const next = scenario.says[++turn]
    if (!next) break
    session.send(next)
  }
}
await session.close()
// what was measured of writes: the id a tool call is asked about under, the id the stream gave it, and the id its
// change was logged under are one and the same
const sql = new DatabaseSync(bookPath, { readOnly: true })
const logged = sql.prepare("SELECT name, actor, tool_use_id, segment_ids FROM ops ORDER BY id").all().map((row) => ({ ...row }))
sql.close()
const streamed = lines.map((line) => JSON.parse(line)).filter((m) => m.type === "assistant").flatMap((m) => m.message.content).filter((b: { type: string; name?: string }) => b.type === "tool_use" && WRITE_TOOLS.includes(b.name ?? "")).map((b: { id: string }) => b.id)
if (asked.length || logged.length) console.log("writes:", JSON.stringify({ asked, streamed, logged }))
writer.close()
book.close()

writeFileSync(join(fixtures, `${name}.jsonl`), lines.join("\n") + "\n")
if (sessionId) {
  const stored = await getSessionMessages(sessionId, { dir: cwd, includeSystemMessages: true })
  writeFileSync(join(fixtures, `${name}.stored.json`), scrub(JSON.stringify(stored, null, 1)) + "\n")
  await deleteSession(sessionId, { dir: cwd })
  // Claude Code keeps a folder per working folder under its projects, named from the path; this run's is now empty
  // and is taken away too (rmdir removes nothing that holds anything)
  try {
    rmdirSync(join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "projects", realpathSync(cwd).replace(/[^A-Za-z0-9]/g, "-")))
  } catch {
    // not empty, or not there: left alone
  }
  console.log(`recorded ${lines.length} messages and ${stored.length} stored ones as ${name}; the conversation's file is removed`)
}
rmSync(work, { recursive: true, force: true })
