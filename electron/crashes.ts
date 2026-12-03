// Crashes counted over a stretch of time, for what the shell starts again after one — the server, the window's page —
// so that what keeps crashing is not started again for ever.

export function crashCounter({ withinMs, now = Date.now }: { withinMs: number; now?: () => number }) {
  const times: number[] = []
  return {
    /** Count a crash; returns how many there were within the stretch, this one included. */
    count(): number {
      const t = now()
      times.push(t)
      while (times[0] !== undefined && t - times[0] > withinMs) times.shift()
      return times.length
    },
  }
}
