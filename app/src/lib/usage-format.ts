// How much is used, written as the panel's usage card writes it (usage-format.test.ts): as Claude Code's own /context and
// /usage write it.

/** Tokens in thousands, to a tenth below a thousand thousand: 35.2k, 686.5k, 1000k. */
export function tokensShort(tokens: number): string {
  const thousands = tokens / 1000
  if (thousands >= 1000) return `${Math.round(thousands)}k`
  return `${Number(thousands.toFixed(1))}k`
}

/** A share of the window, to a tenth while it is under 10%: 0.3%, 3.3%, 28%. */
export function share(tokens: number, of: number): string {
  if (of <= 0) return "0%"
  const percent = (tokens / of) * 100
  return percent < 10 ? `${Number(percent.toFixed(1))}%` : `${Math.round(percent)}%`
}

/** When a limit resets (ISO 8601), in the person's own time: Dec 7, 8:00 AM. */
export function resetsOn(iso: string, timeZone?: string): string {
  const at = new Date(iso)
  if (Number.isNaN(at.getTime())) return iso
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone }).format(at)
}
