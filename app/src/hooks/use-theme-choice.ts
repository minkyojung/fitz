import { useCallback, useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import type { Theme } from "@shared/protocol.ts"

import { request } from "@/data/api"
import { live } from "@/lib/live"

/** The window's theme as the shell has it, and asking for another (docs/settings.md §2.1). Asked of the server as this
 *  begins and whenever the live channel opens again; told by it each time the shell changes it, in the menu too.
 *  undefined until known; null when there is no shell to change it (the server run alone). A theme chosen shows at
 *  once; what the shell then says is what stands. */
export function useThemeChoice(): { theme: Theme | null | undefined; choose: (theme: Theme) => void } {
  const [theme, setTheme] = useState<Theme | null>()
  // what the server is heard to say is counted: an answer asked for before the last thing heard is older than it
  const heard = useRef(0)
  const ask = useCallback(() => {
    const asked = heard.current
    request("getTheme", {}).then(
      (now) => { if (heard.current === asked) setTheme(now) },
      (e: unknown) => toast.error("The theme could not be read", { description: e instanceof Error ? e.message : String(e) }),
    )
  }, [])
  useEffect(
    () =>
      live().listen({
        onOpen: () => ask(),
        onMessage: (message) => {
          if (message.type !== "theme") return
          heard.current += 1
          setTheme(message.theme)
        },
      }),
    [ask],
  )
  const choose = (next: Theme) => {
    setTheme(next)
    // refused, or lost on the way: the theme is as the server has it
    request("setTheme", { theme: next }).catch((e: unknown) => {
      toast.error("The theme could not be changed", { description: e instanceof Error ? e.message : String(e) })
      ask()
    })
  }
  return { theme, choose }
}
