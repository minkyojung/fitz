// What the conversation's Claude is doing, said in its header (conversation-status.test.ts): waiting for the
// translator's answer to a write it asked to make, at work (thinking, writing, using a tool, compacting, trying a
// request again — all said in the conversation itself), or nothing to say. Claude Code's own word for the first is
// requires_action; here it is known by the questions put to the translator.

export type ConversationStatus = "waiting" | "working" | null

export function conversationStatus({ working, asking }: { working: boolean; asking: number }): ConversationStatus {
  if (asking > 0) return "waiting"
  return working ? "working" : null
}
