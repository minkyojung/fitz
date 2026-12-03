// A book that could not be opened: the person is told why and offered to put a copy back, until one opens or they quit.
import assert from "node:assert/strict"
import { test } from "node:test"

import { recover } from "./recover.ts"

/** Answers given in turn, and what was asked. */
function person(answers: { ask: ("quit" | "restore")[]; choose: (string | null)[] }) {
  const asked: string[] = []
  return {
    asked,
    ask: async (why: string) => { asked.push(why); return answers.ask.shift()! },
    choose: async () => answers.choose.shift() ?? null,
  }
}

test("a copy that opens ends it, with the server on it", async () => {
  const p = person({ ask: ["restore"], choose: ["/b/book.2026-12-01.db"] })
  const tried: string[] = []
  const running = await recover("the book is damaged", { ...p, startOn: async (from) => { tried.push(from); return { on: from } } })
  assert.deepEqual(running, { on: "/b/book.2026-12-01.db" })
  assert.deepEqual(p.asked, ["the book is damaged"])
  assert.deepEqual(tried, ["/b/book.2026-12-01.db"])
})

test("quitting ends it with nothing", async () => {
  const p = person({ ask: ["quit"], choose: [] })
  assert.equal(await recover("the book is damaged", { ...p, startOn: async () => assert.fail("nothing is started") }), null)
})

test("no copy picked, it asks again; a copy that does not open, it asks again saying why", async () => {
  const p = person({ ask: ["restore", "restore", "restore"], choose: [null, "/b/junk.db", "/b/good.db"] })
  const running = await recover("the book is damaged", {
    ...p,
    startOn: async (from) => {
      if (from === "/b/junk.db") throw new Error("/b/junk.db cannot be put back: it is not a fitz book")
      return from
    },
  })
  assert.equal(running, "/b/good.db")
  assert.deepEqual(p.asked, ["the book is damaged", "the book is damaged", "/b/junk.db cannot be put back: it is not a fitz book"])
})
