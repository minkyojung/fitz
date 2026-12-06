import { useEffect, useState } from "react"

import type { ModelChoice } from "@shared/live-protocol.ts"

import { live } from "@/lib/live"

/** The models Claude Code offers, asked of the server as this begins and again each time `again` changes (the model's
 *  popover opening, a turn ending), as how much is used is asked. undefined until the server has answered; null while
 *  Claude Code cannot be asked. */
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

/** The models Claude Code offers, for no conversation (the settings): as any last said, or, none having said, as a
 *  Claude Code started for that alone says. Asked as this begins and each time the live channel opens again.
 *  undefined until the server has answered; null while Claude Code cannot be asked. */
export function useOfferedModels(): ModelChoice[] | null | undefined {
  const [models, setModels] = useState<ModelChoice[] | null>()
  useEffect(
    () =>
      live().listen({
        onOpen: () => live().send({ type: "models" }),
        onMessage: (message) => {
          if (message.type === "models" && message.convId === undefined) setModels(message.models)
        },
      }),
    [],
  )
  return models
}
