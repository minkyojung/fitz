import { useEffect, useState } from "react"

import type { ModelChoice } from "@shared/live-protocol.ts"

import { live } from "@/lib/live"

/** The models Claude Code offers, asked of the server as this begins and again each time `again` changes (the model's
 *  popover opening, a turn ending: a Claude Code started since knows them), as how much is used is asked. undefined
 *  until the server has answered; null while no Claude Code has said. */
export function useModels(convId: string, again: unknown): ModelChoice[] | null | undefined {
  const [models, setModels] = useState<ModelChoice[] | null>()
  useEffect(
    () =>
      live().listen({
        onOpen: () => live().send({ type: "models", convId }),
        onMessage: (message) => {
          if (message.type === "models" && message.convId === convId) setModels(message.models)
        },
      }),
    [convId],
  )
  useEffect(() => {
    live().send({ type: "models", convId })
  }, [convId, again])
  return models
}
