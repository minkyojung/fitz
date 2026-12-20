import assert from "node:assert/strict"
import { test } from "node:test"

import { formatDuration } from "./duration.ts"

test("a turn's time, as it is said under it: tenths under ten seconds, then whole units", () => {
  const said = (ms: number) => formatDuration(ms)
  // a turn that failed at once (nologin took 55 ms) is not said to have taken no time
  assert.equal(said(0), "0.1s")
  assert.equal(said(55), "0.1s")
  assert.equal(said(4622), "4.6s")
  assert.equal(said(9_949), "9.9s")
  // where tenths would round up to ten seconds, whole seconds begin
  assert.equal(said(9_950), "10s")
  assert.equal(said(18_486), "18s")
  assert.equal(said(59_499), "59s")
  assert.equal(said(59_500), "1m 0s")
  assert.equal(said(64_000), "1m 4s")
  assert.equal(said(3_599_499), "59m 59s")
  assert.equal(said(3_599_500), "1h 0m")
  assert.equal(said(3_720_000), "1h 2m")
})
