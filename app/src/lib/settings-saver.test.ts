// Saving the settings: one save at a time, in order, what waits merged; and what waits sent at once as the page goes.
import assert from "node:assert/strict"
import { test } from "node:test"

import type { Settings } from "@shared/protocol.ts"

import { settingsSaver } from "./settings-saver.ts"

/** A server that answers when told to: what was sent, in order, and how. */
function server() {
  const sent: { some: Partial<Settings>; keepalive: boolean }[] = []
  const answers: { done: () => void; fail: (e: Error) => void }[] = []
  const send = (some: Partial<Settings>, keepalive: boolean) => {
    sent.push({ some, keepalive })
    return new Promise<void>((done, fail) => answers.push({ done, fail }))
  }
  /** Answer the oldest save not yet answered, and let what follows it run. */
  const answer = async (error?: Error) => {
    const next = answers.shift()!
    if (error) next.fail(error)
    else next.done()
    await new Promise((settled) => setTimeout(settled))
  }
  return { sent, send, answer }
}

test("one save at a time: what is given meanwhile waits, merged, and goes once the one before is answered", async () => {
  const { sent, send, answer } = server()
  const saver = settingsSaver(send, () => assert.fail("nothing fails"))
  saver.save({ sidebarOpen: false })
  saver.save({ claudeOpen: true })
  saver.save({ claudeWidth: 400 })
  saver.save({ claudeOpen: false })
  assert.deepEqual(sent, [{ some: { sidebarOpen: false }, keepalive: false }])
  await answer()
  assert.deepEqual(sent.slice(1), [{ some: { claudeOpen: false, claudeWidth: 400 }, keepalive: false }])
  await answer()
  assert.equal(sent.length, 2)
  saver.save({ scanSize: 30 })
  assert.deepEqual(sent.slice(2), [{ some: { scanSize: 30 }, keepalive: false }])
})

test("a save that fails is said, and the next still goes", async () => {
  const { sent, send, answer } = server()
  const failed: unknown[] = []
  const saver = settingsSaver(send, (e) => failed.push(e))
  saver.save({ sidebarOpen: false })
  saver.save({ claudeOpen: true })
  await answer(new Error("the disk is full"))
  assert.deepEqual(failed.map((e) => (e as Error).message), ["the disk is full"])
  assert.deepEqual(sent.slice(1), [{ some: { claudeOpen: true }, keepalive: false }])
})

test("as the page goes, what waits is sent at once, on a request that outlives the page; with nothing waiting, nothing", async () => {
  const { sent, send } = server()
  const saver = settingsSaver(send, () => {})
  saver.flush()
  assert.equal(sent.length, 0)
  saver.save({ sidebarOpen: false })
  saver.save({ claudeOpen: true })
  saver.flush()
  assert.deepEqual(sent, [{ some: { sidebarOpen: false }, keepalive: false }, { some: { claudeOpen: true }, keepalive: true }])
  saver.flush()
  assert.equal(sent.length, 2)
})
