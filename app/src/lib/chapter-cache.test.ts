// What a chapter's view shows, asked for once and kept, as the book is.
import assert from "node:assert/strict"
import { test } from "node:test"

import { cacheOf } from "./chapter-cache.ts"

/** A loader that counts its asks, and answers when told. */
function loader() {
  const asked: number[] = []
  const answers = new Map<number, { resolve: (v: string) => void; reject: (e: Error) => void }>()
  const load = (key: number) => {
    asked.push(key)
    return new Promise<string>((resolve, reject) => answers.set(key, { resolve, reject }))
  }
  return { load, asked, answer: (key: number, value: string) => answers.get(key)!.resolve(value), fail: (key: number) => answers.get(key)!.reject(new Error("down")) }
}

test("asked once, whoever asks meanwhile given the same answer; held once it has come", async () => {
  const l = loader()
  const cache = cacheOf(l.load)
  const first = cache.get(1, 0)
  assert.equal(cache.get(1, 0), first)
  assert.equal(cache.peek(1, 0), undefined)
  l.answer(1, "one")
  assert.equal(await first, "one")
  assert.equal(cache.peek(1, 0), "one")
  assert.equal(await cache.get(1, 0), "one")
  assert.deepEqual(l.asked, [1])
})

test("the book changed: what was kept is not shown again, for any chapter", async () => {
  const l = loader()
  const cache = cacheOf(l.load)
  const one = cache.get(1, 0)
  l.answer(1, "one")
  await one
  const two = cache.get(2, 0)
  l.answer(2, "two")
  await two
  // the book at its next change
  assert.equal(cache.peek(1, 1), undefined)
  const again = cache.get(1, 1)
  assert.equal(cache.peek(2, 0), undefined, "what was kept as it was before goes")
  l.answer(1, "one, changed")
  assert.equal(await again, "one, changed")
  assert.deepEqual(l.asked, [1, 2, 1])
})

test("a failure is not kept: the next ask asks again", async () => {
  const l = loader()
  const cache = cacheOf(l.load)
  const first = cache.get(1, 0)
  l.fail(1)
  await assert.rejects(first, /down/)
  assert.equal(cache.peek(1, 0), undefined)
  const second = cache.get(1, 0)
  l.answer(1, "one")
  assert.equal(await second, "one")
  assert.deepEqual(l.asked, [1, 1])
})
