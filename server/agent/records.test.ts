// What the app keeps of the conversations, in a book of the test's own.
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { after, before, describe, test } from "node:test"

import { Checks } from "../../shared/checks.ts"
import { COPY, ofTheRealBook } from "../testing.ts"
import { fixtureBook } from "./fixture-book.ts"
import { openRecords, type Records } from "./records.ts"

describe("the records of the conversations: the turns' verdicts", () => {
  let dir: string
  let path: string
  let records: Records
  let sql: DatabaseSync
  before(async () => {
    dir = mkdtempSync(join(tmpdir(), "fitz-records-"))
    path = await fixtureBook(join(dir, "book.db"))
    records = openRecords(path)
    sql = new DatabaseSync(path)
  })
  after(() => {
    records?.close()
    sql?.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const turn = (userUuid: string, checks: Checks | null) => ({ sessionId: "s1", userUuid, reason: "completed", isError: false, ms: 10, cost: 0.1, checks })

  test("a verdict is kept with its turn and read back as it was; a turn without one has none", () => {
    const verdicts: Record<string, Checks | null> = {
      u1: null,
      u2: { checked: [3], rounds: [[]] },
      u3: { checked: [2, 5], rounds: [[{ segmentId: 5, kind: "term", term: "inspector", forms: ["감찰관"] }, { segmentId: 2, kind: "note", noteId: 7, noteKind: "author", quote: "부두" }], []] },
      u4: { checked: [5], rounds: [], error: "the turn ended before it could be checked" },
      // since 2026-12-20, with the version each paragraph was checked at; those before (u2) have none
      u5: { checked: [3, 5], rounds: [[]], versions: { 3: 6, 5: 9 } },
    }
    for (const [uuid, checks] of Object.entries(verdicts)) records.addTurn(turn(uuid, checks))
    assert.deepEqual(Object.fromEntries(records.turns("s1").map((t) => [t.userUuid, t.checks])), verdicts)
    assert.equal(sql.prepare("SELECT checks FROM agent_turn WHERE user_uuid = 'u1'").get()?.checks, null, "none is NULL, not the text 'null'")
    assert.equal(sql.prepare("SELECT checks FROM agent_turn WHERE user_uuid = 'u2'").get()?.checks, '{"checked":[3],"rounds":[[]]}', "as the prototype wrote them")
  })

  test("a verdict that cannot be read is one that says so — never a pass, and never in the way of the conversation", () => {
    for (const [i, bad] of ["not json", "null", "{}", '{"checked":[3]}', '{"checked":["3"],"rounds":[[]]}', '{"checked":[3],"rounds":[[{"kind":"unheard-of"}]]}'].entries())
      sql.prepare("INSERT INTO agent_turn(session_id, user_uuid, reason, checks) VALUES ('s2', ?, 'completed', ?)").run(`b${i}`, bad)
    const read = records.turns("s2")
    assert.equal(read.length, 6)
    for (const t of read) assert.deepEqual(t.checks, { checked: [], rounds: [], error: "the verdict kept for this turn could not be read" }, t.userUuid)
  })

  test("a tool call's answer is kept once: the first stands", () => {
    const answer = { toolUseId: "toolu_1", conversationId: "c", model: "claude-opus-5-5", tool: "set_translation" as const, asked: true, input: { id: 3, text: "하나" }, preview: { kind: "translation" as const, segmentId: 3, before: "", after: "하나", status: "untranslated", demoted: false }, segmentId: 3, baseVersion: 3 }
    records.addDecision({ ...answer, decision: "deny" })
    records.addDecision({ ...answer, decision: "allow" })
    assert.deepEqual(sql.prepare("SELECT decision, asked, input, segment_id, base_version FROM agent_decision WHERE tool_use_id = 'toolu_1'").all().map((r) => ({ ...r })), [{ decision: "deny", asked: 1, input: '{"id":3,"text":"하나"}', segment_id: 3, base_version: 3 }])
    assert.match(String(sql.prepare("SELECT decided_at FROM agent_decision").get()?.decided_at), /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/)
  })

  test("every verdict the prototype kept is of this shape", ofTheRealBook, () => {
    const copy = new DatabaseSync(COPY, { readOnly: true })
    try {
      const kept = copy.prepare("SELECT checks FROM agent_turn WHERE checks IS NOT NULL").all()
      assert.ok(kept.length >= 100, "the copy has verdicts")
      for (const { checks } of kept) assert.deepEqual(Checks.parse(JSON.parse(String(checks))), JSON.parse(String(checks)))
    } finally {
      copy.close()
    }
  })
})
