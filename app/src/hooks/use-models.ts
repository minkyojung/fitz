import { useEffect, useState } from "react"

import type { ModelChoice } from "@shared/live-protocol.ts"

import { live } from "@/lib/live"

/** The models Claude Code offers, asked of the server whenever `wanted` becomes true (the model's popover is opened),
 *  as how much is used is. undefined until the server has answered; null when no Claude Code has said yet. */
export function useModels(convId: string, wanted: boolean): ModelChoice[] | null | undefined {
  const [models, setModels] = useState<ModelChoice[] | null>()
  useEffect(() => {
    if (!wanted) return
    const stop = live().listen({
      onOpen: () => live().send({ type: "models", convId }),
      onMessage: (message) => {
        if (message.type === "models" && message.convId === convId) setModels(message.models)
      },
    })
    return () => stop()
  }, [convId, wanted])
  return models
}
