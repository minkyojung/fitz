// A tool's input read while Claude is still writing it: as much as is whole, never a guess.
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { test } from "node:test"

import { partialJson } from "./partial-json.ts"

test("nothing yet, or only the start of a name: nothing can be read", () => {
  for (const text of ["", "{", '{"', '{"i', '{"id"', '{"id":', '{"id": ']) assert.deepEqual(partialJson(text), {}, text)
})

test("a number is read once a comma or the end shows it whole, not while it may still grow", () => {
  assert.deepEqual(partialJson('{"id":5'), {})
  assert.deepEqual(partialJson('{"id":57,'), { id: 57 })
  assert.deepEqual(partialJson('{"id":57}'), { id: 57 })
})

test("a string cut short is read as far as it came", () => {
  assert.deepEqual(partialJson('{"id":5,"text":"검사관이 마침'), { id: 5, text: "검사관이 마침" })
  assert.deepEqual(partialJson('{"term":"Mara'), { term: "Mara" })
  // cut after a backslash: the escape is not half-read
  assert.deepEqual(partialJson('{"id":5,"text":"그가 \\'), { id: 5, text: "그가 " })
  assert.deepEqual(partialJson('{"id":5,"text":"그가 \\"'), { id: 5, text: '그가 "' })
})

test("arrays and objects inside are closed where they were cut", () => {
  assert.deepEqual(partialJson('{"ids":[3,4'), { ids: [3] })
  assert.deepEqual(partialJson('{"ids":[3,4,'), { ids: [3, 4] })
  assert.deepEqual(partialJson('{"ids":[3,4],"around":'), { ids: [3, 4] })
})

test("every cut of every input in the recordings reads as part of the whole input, never as something else", () => {
  const dir = join(import.meta.dirname, "../../../../server/agent/fixtures")
  let cuts = 0
  for (const name of ["write", "check", "note", "term", "edit"]) {
    const messages = readFileSync(join(dir, `${name}.jsonl`), "utf8").split("\n").filter(Boolean).map((line) => JSON.parse(line))
    let text: string | null = null
    for (const m of messages) {
      const event = m.type === "stream_event" ? m.event : null
      if (event?.type === "content_block_start" && event.content_block?.type === "tool_use") text = ""
      else if (text !== null && event?.type === "content_block_delta" && event.delta?.type === "input_json_delta") text += event.delta.partial_json
      else if (text !== null && event?.type === "content_block_stop") {
        const whole = JSON.parse(text || "{}") as Record<string, unknown>
        for (let at = 0; at <= text.length; at++) {
          const read = partialJson(text.slice(0, at)) as Record<string, unknown>
          for (const [key, value] of Object.entries(read)) {
            // what was read is the whole input's — or, for a string cut short, the start of it
            if (typeof value === "string") assert.ok(String(whole[key]).startsWith(value), `${name} ${key} at ${at}`)
            else if (Array.isArray(value)) assert.deepEqual(value, (whole[key] as unknown[]).slice(0, value.length), `${name} ${key} at ${at}`)
            else assert.deepEqual(value, whole[key], `${name} ${key} at ${at}`)
          }
          cuts++
        }
        assert.deepEqual(partialJson(text), whole)
        text = null
      }
    }
  }
  assert.ok(cuts > 500, `${cuts} cuts`)
})
