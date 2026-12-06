// The effort a model is run at: one rule for the server, which runs it (server/agent/models.ts), and the page, which
// shows it. Tested in server/agent/models.test.ts.
import { EFFORTS, type Effort } from "./protocol.ts"

/** The effort a model is run at, given the one chosen: that one, if the model can run at it; else the highest the model
 *  can that is below it, or its lowest. A model that takes no effort keeps what was chosen (Claude Code ignores it). */
export function fitEffort(efforts: readonly Effort[], chosen: Effort): Effort {
  if (!efforts.length || efforts.includes(chosen)) return chosen
  const rank = EFFORTS.indexOf(chosen)
  return [...efforts].reverse().find((e) => EFFORTS.indexOf(e) < rank) ?? efforts[0]!
}
