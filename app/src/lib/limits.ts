// The plan's limit and a request tried again, said for the panel (limits.test.ts). Types only from elsewhere: Node runs
// the test without the page's import aliases.
import type { Limit, Retry } from "@shared/fold.ts"

/** Which limit, as a person says it. The SDK's names: five_hour, seven_day, seven_day_opus, seven_day_sonnet,
 *  seven_day_overage_included, overage. */
export function limitName(window: string | null): string {
  switch (window) {
    case "five_hour":
      return "5-hour limit"
    case "seven_day":
    case "seven_day_overage_included":
      return "weekly limit"
    case "seven_day_opus":
      return "weekly Opus limit"
    case "seven_day_sonnet":
      return "weekly Sonnet limit"
    case "overage":
      return "extra usage limit"
    default:
      return "usage limit"
  }
}

/** When a limit resets, in the person's own time: the hour within a day, the day and hour after. `resetsAt` is in
 *  seconds since 1970, as Claude Code says it; `now` too. */
export function resetsWhen(resetsAt: number, now: number, timeZone?: string): string {
  const at = new Date(resetsAt * 1000)
  const time = new Intl.DateTimeFormat("en-US", { hour: "numeric", minute: "2-digit", timeZone }).format(at)
  if (resetsAt <= now) return "now"
  if (resetsAt - now < 24 * 60 * 60) return `at ${time}`
  const day = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone }).format(at)
  return `${day} at ${time}`
}

const capital = (said: string) => said.charAt(0).toUpperCase() + said.slice(1)

/** What the panel says of the plan's limit: nothing while it is allowed; a warning as it nears; that it is reached, and
 *  when Claude can be used again. How much is used only when Claude Code said it. */
export function limitSaid(limit: Limit | null, now: number, timeZone?: string): { reached: boolean; title: string; description: string | null } | null {
  if (!limit || limit.status === "allowed") return null
  const name = limitName(limit.window)
  const reset = limit.resetsAt === null ? null : resetsWhen(limit.resetsAt, now, timeZone)
  if (limit.status === "rejected")
    return { reached: true, title: `${capital(name)} reached`, description: reset ? `Claude can be used again ${reset}.` : "Claude can be used again once it resets." }
  return {
    reached: false,
    title: limit.utilization === null ? `Nearing your ${name}` : `${Math.round(limit.utilization * 100)}% of your ${name} used`,
    description: reset ? `It resets ${reset}.` : null,
  }
}

/** Why a request is tried again, as the SDK's error codes go. */
const WHY: Record<string, string> = {
  overloaded: "Claude is overloaded",
  rate_limit: "Claude's rate limit was hit",
  server_error: "Claude had a problem on its side",
}

/** What the panel says while a request is tried again: why, and which try of how many. */
export function retrySaid(retry: Retry): string {
  const why = (retry.error && WHY[retry.error]) ?? "The request failed"
  return retry.max > 0 ? `${why} · retrying (${retry.attempt} of ${retry.max})` : `${why} · retrying`
}
