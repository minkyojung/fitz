// How long the server kept work waiting. It does everything on one thread — the page's requests, Claude's answers, the
// book's database — so whatever runs long holds up all the rest. Node measures it (perf_hooks.monitorEventLoopDelay);
// this says what it measured, every so often, in the app's log (docs/structure-review.md §4).
import { monitorEventLoopDelay } from "node:perf_hooks"

/** How often what was measured is said, and measured afresh. */
const EVERY_MS = 10 * 60_000

/** How often Node looks, in ms. What it records is the whole time between two looks, so this much of it is not waiting. */
const RESOLUTION_MS = 10

export function watchLoopDelay({ every = EVERY_MS, say = (line: string) => console.log(line) }: { every?: number; say?: (line: string) => void } = {}) {
  const delay = monitorEventLoopDelay({ resolution: RESOLUTION_MS })
  delay.enable()
  const ms = (ns: number) => Math.max(0, Math.round(ns / 1e6 - RESOLUTION_MS))
  /** Say what was measured since the last time, if anything was, and begin again. */
  const report = () => {
    if (delay.count === 0) return
    say(`the server kept work waiting: half the time under ${ms(delay.percentile(50))} ms, 99% under ${ms(delay.percentile(99))} ms, at most ${ms(delay.max)} ms`)
    delay.reset()
  }
  const timer = setInterval(report, every)
  timer.unref()
  return {
    report,
    /** Say what is left to say, and stop measuring. */
    stop(): void {
      clearInterval(timer)
      report()
      delay.disable()
    },
  }
}
