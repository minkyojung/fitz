import { useEffect, useState } from "react"

/** The time, in seconds since 1970, kept as state and moved on every `everyMs`: what is said from it ("resets at 3:00
 *  PM") is said again as time passes, and drawing stays pure. */
export function useNow(everyMs = 60_000): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000))
  useEffect(() => {
    const tick = setInterval(() => setNow(Math.floor(Date.now() / 1000)), everyMs)
    return () => clearInterval(tick)
  }, [everyMs])
  return now
}
