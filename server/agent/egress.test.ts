import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdtempSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { test } from "node:test"

import { egressLog } from "./egress.ts"

test("each thing sent is a line: when, which conversation, what kind, how many bytes and their hash — never the words", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "fitz-egress-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const path = join(dir, "agent", "egress.jsonl")
  const record = egressLog(path)
  record({ convId: "c1", kind: "message", text: "첫 장을 읽어 줘." })
  record({ convId: "c1", kind: "tool", tool: "read", toolUseId: "toolu_1", text: '{"segments":[]}' })

  const written = readFileSync(path, "utf8")
  assert.ok(!written.includes("첫 장") && !written.includes("segments"), "the words are not kept here")
  const lines = written.trimEnd().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>)
  const hash = (text: string) => createHash("sha256").update(text).digest("hex")
  assert.deepEqual(lines.map(({ at, ...rest }) => (assert.ok(!Number.isNaN(Date.parse(String(at)))), rest)), [
    { convId: "c1", kind: "message", bytes: Buffer.byteLength("첫 장을 읽어 줘."), sha256: hash("첫 장을 읽어 줘.") },
    { convId: "c1", kind: "tool", tool: "read", toolUseId: "toolu_1", bytes: 15, sha256: hash('{"segments":[]}') },
  ])
})

test("what cannot be recorded says so: the caller does not send it", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "fitz-egress-"))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  // a folder where the file would be
  const record = egressLog(dir)
  assert.throws(() => record({ convId: "c1", kind: "message", text: "x" }))
})
