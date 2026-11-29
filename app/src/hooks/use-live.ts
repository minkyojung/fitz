import { useEffect, useEffectEvent, useRef } from "react"

import { connectLive } from "@/lib/live"

/** Follow the book over the live channel: `onChanged` whenever the server says it changed — and whenever the page may
 *  have missed it saying so: after the connection dropped, or when the server is another boot than the one known. */
export function useLive(onChanged: () => void) {
  const bootId = useRef<string | null>(null)
  const changed = useEffectEvent(onChanged)
  useEffect(
    () =>
      connectLive({
        onOpen: (again) => {
          if (again) changed()
        },
        onMessage: (message) => {
          if (message.type === "changed") changed()
          if (message.type === "hello") {
            if (bootId.current !== null && bootId.current !== message.bootId) changed()
            bootId.current = message.bootId
          }
        },
      }),
    [],
  )
}
