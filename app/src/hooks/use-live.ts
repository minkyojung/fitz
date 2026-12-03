import { useEffect, useEffectEvent, useRef } from "react"

import { live } from "@/lib/live"

/** Follow the book over the live channel: `onChanged(false)` whenever the server says it changed — and `onChanged(true)`
 *  whenever the page may have missed it saying so: after the connection dropped, or when the server is another boot than
 *  the one known. */
export function useLive(onChanged: (missed: boolean) => void) {
  const bootId = useRef<string | null>(null)
  const changed = useEffectEvent(onChanged)
  useEffect(
    () =>
      live().listen({
        onOpen: (again) => {
          if (again) changed(true)
        },
        onMessage: (message) => {
          if (message.type === "changed") changed(false)
          if (message.type === "hello") {
            if (bootId.current !== null && bootId.current !== message.bootId) changed(true)
            bootId.current = message.bootId
          }
        },
      }),
    [],
  )
}
