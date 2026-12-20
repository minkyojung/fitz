import { useEffect, useState } from "react"
import { toast } from "sonner"

import type { ClaudeAuth } from "@shared/protocol.ts"

import { request } from "@/data/api"
import { useLoad } from "@/hooks/use-load"

/** Whether Claude Code is signed in, as it says itself — asked as the panel opens, again whenever `askAgain` changes (a
 *  turn ended for want of a sign-in), and, while signed out, each time the window has the focus again (back from the
 *  sign-in in Terminal). null while it is not known, or cannot be: nothing is held back then. `signIn` opens Claude
 *  Code's own sign-in, in Terminal; `opened` says it was, until it is done. `asked`: the server has answered, so a null
 *  `auth` is one that cannot be told, not one not yet known. */
export function useClaudeAuth(askAgain: number): { auth: ClaudeAuth | null; asked: boolean; signIn: () => Promise<void>; opened: boolean } {
  const [back, setBack] = useState(0)
  const loaded = useLoad("claude-auth", (signal) => request("claudeAuth", {}, signal), askAgain + back)
  const auth = loaded.status === "ready" ? loaded.data : null
  const signedOut = auth?.loggedIn === false

  useEffect(() => {
    if (!signedOut) return
    const focused = () => setBack((n) => n + 1)
    window.addEventListener("focus", focused)
    return () => window.removeEventListener("focus", focused)
  }, [signedOut])

  const [opened, setOpened] = useState(false)
  const signIn = async () => {
    try {
      await request("signInToClaude", {})
      setOpened(true)
    } catch (e) {
      toast.error("The sign-in could not be opened", { description: e instanceof Error ? e.message : String(e) })
    }
  }
  return { auth, asked: loaded.status !== "loading", signIn, opened: opened && signedOut }
}
