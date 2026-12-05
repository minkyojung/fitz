import { useEffect, useState } from "react"

import type { ContextUsage, PlanUsage } from "@shared/live-protocol.ts"

import { live } from "@/lib/live"

/** How much the conversation's context and the plan's limits are used, asked of the server whenever `wanted` becomes
 *  true (the usage card is opened), as the conversations' list is asked for. undefined until the server has answered. */
export function useUsage(convId: string, wanted: boolean): { context: ContextUsage | null; plan: PlanUsage | null } | undefined {
  const [usage, setUsage] = useState<{ context: ContextUsage | null; plan: PlanUsage | null }>()
  useEffect(() => {
    if (!wanted) return
    const stop = live().listen({
      onOpen: () => live().send({ type: "usage", convId }),
      onMessage: (message) => {
        if (message.type === "usage" && message.convId === convId) setUsage({ context: message.context, plan: message.plan })
      },
    })
    return () => {
      stop()
      setUsage(undefined)
    }
  }, [convId, wanted])
  return usage
}
