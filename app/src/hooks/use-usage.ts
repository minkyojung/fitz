import { useEffect, useState } from "react"

import type { ContextUsage, PlanUsage } from "@shared/live-protocol.ts"

import { live } from "@/lib/live"

/** A turn's end, as Claude Code says it: what it has used is said again after it. */
const endsATurn = (message: unknown) => typeof message === "object" && message !== null && (message as { type?: unknown }).type === "result"

/** How much the conversation's context and the plan's limits are used, asked of the server as the panel opens, after
 *  each turn of the conversation, and whenever `wanted` becomes true (the usage card is opened) — the usage button's
 *  gauge says the context as it is. What the server cannot say now (its Claude Code ended, idle) is as last said.
 *  undefined until the server has answered. */
export function useUsage(convId: string, wanted: boolean): { context: ContextUsage | null; plan: PlanUsage | null } | undefined {
  const [usage, setUsage] = useState<{ context: ContextUsage | null; plan: PlanUsage | null }>()
  useEffect(() => {
    const ask = () => live().send({ type: "usage", convId })
    return live().listen({
      onOpen: ask,
      onMessage: (message) => {
        if (message.type === "usage" && message.convId === convId) setUsage((was) => ({ context: message.context ?? was?.context ?? null, plan: message.plan ?? was?.plan ?? null }))
        else if (message.type === "message" && message.convId === convId && endsATurn(message.message)) ask()
      },
    })
  }, [convId])
  useEffect(() => {
    if (wanted) live().send({ type: "usage", convId })
  }, [convId, wanted])
  return usage
}
