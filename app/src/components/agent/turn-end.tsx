import type { End } from "@/components/agent/blocks"
import { TurnVerdict } from "@/components/turn-verdict"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { MessageFooter } from "@/components/ui/message"
import { formatDuration } from "@/lib/duration"

/** What a turn that ended on Claude Code's own error says (its codes as the SDK names them), in the translator's terms:
 *  what happened, and what to do. One not named here says its code. */
const ERRORS: Record<string, string> = {
  authentication_failed: "Claude is not signed in: nothing was sent to it.",
  oauth_org_not_allowed: "Claude's account may not be used here: sign in with another.",
  billing_error: "Claude's account has a billing problem: see claude.ai.",
  account_on_hold: "Claude's account is on hold: see claude.ai.",
  verification_required: "Claude's account needs verifying: see claude.ai.",
  rate_limit: "Claude's usage limit is reached: try again later.",
  overloaded: "Claude is overloaded just now: try again in a moment.",
  server_error: "Claude had a problem on its side: try again.",
  max_output_tokens: "Claude's answer was too long and was cut short.",
}

/** A turn's error in the translator's terms. */
const errorSaid = (code: string) => ERRORS[code] ?? `The turn ended with an error (${code})`

/** What is said under Claude's message once its turn has ended, in shadcn's message footer: an error in a destructive
 *  bubble, as errors in a conversation are; the app's verdict on what was written; and, quietly, that the translator
 *  stopped it and how long it took: the turn's whole time as Claude Code gives it (`duration_ms`). Whether a wait for
 *  the translator's answer is in it has not been measured. */
export function TurnEnd({ end }: { end: End }) {
  return (
    <>
      {end.error && (
        <Bubble variant="destructive" data-item="turn" role="alert">
          <BubbleContent>{errorSaid(end.error)}</BubbleContent>
        </Bubble>
      )}
      {end.verdict && <TurnVerdict checks={end.verdict} changed={end.changed} />}
      {(end.stopped || end.ms !== null) && (
        <MessageFooter className="gap-1.5 px-0 font-normal">
          {end.stopped && <span data-item="turn">Stopped</span>}
          {end.stopped && end.ms !== null && <span aria-hidden="true">·</span>}
          {end.ms !== null && <span data-turn-time>{formatDuration(end.ms)}</span>}
        </MessageFooter>
      )}
    </>
  )
}
