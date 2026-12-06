import { useEffect, useRef } from "react"

import type { Settings } from "@shared/protocol.ts"

/** Give the server some settings to keep (App's `keep`). */
export type Keep = (some: Partial<Settings>) => void

/** Keep `value` as the setting `key`, each time it changes (docs/view-state.md). What it is when first drawn is not kept
 *  again: that is what was loaded, or what is shown until something is chosen. */
export function useKept<K extends keyof Settings>(keep: Keep, key: K, value: Settings[K]): void {
  const now = JSON.stringify(value)
  const last = useRef(now)
  useEffect(() => {
    if (now === last.current) return
    last.current = now
    keep({ [key]: value })
  }, [keep, key, now, value])
}
