// What the server and the page say over the live channel (one WebSocket at /live): a closed list, checked on receipt.
// The book's requests stay on HTTP (protocol.ts); this channel carries what the server has to say unasked.
import { z } from "zod"

/** The book changed: a change was made, taken back or done again — by the translator or by Claude. Said to every page
 *  once it is committed; a page asks again for what it shows. */
export const BookChange = z.strictObject({
  opId: z.int(),
  /** The command, as logged. */
  name: z.string(),
  /** The paragraphs it touched. */
  segmentIds: z.array(z.int()),
  kind: z.enum(["do", "undo", "redo"]),
  actor: z.enum(["translator", "agent"]),
})
export type BookChange = z.infer<typeof BookChange>

/** Server → page. */
export const ServerMessage = z.discriminatedUnion("type", [
  /** The first message on every connection. A boot id other than the one the page knew means the server started
   *  again: what the page holds is from before, and it asks for everything again. */
  z.strictObject({ type: z.literal("hello"), protocol: z.int(), bootId: z.string().min(1) }),
  z.strictObject({ type: z.literal("changed"), change: BookChange }),
  /** What the page sent could not be taken. */
  z.strictObject({ type: z.literal("error"), message: z.string() }),
])
export type ServerMessage = z.infer<typeof ServerMessage>
