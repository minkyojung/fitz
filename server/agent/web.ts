// What Claude may reach outside the book: Claude Code's own web search and page reading (docs/assistant.md §14). Both
// are used unasked and recorded as they go (host.ts); a page on this machine or its network is not read.
import { BlockList, isIP } from "node:net"

/** Claude Code's own tools that a conversation has: none of its files or shell, only the web. */
export const WEB_TOOLS = ["WebSearch", "WebFetch"]

/** Addresses that are this machine or its own network. Claude Code itself refuses `localhost` and names without a dot,
 *  but reads an address given as numbers (measured, 2.1.332: http://127.0.0.1 was tried, upgraded to https). */
const LOCAL = new BlockList()
for (const [net, prefix] of [["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.168.0.0", 16]] as const) LOCAL.addSubnet(net, prefix, "ipv4")
for (const [net, prefix] of [["::", 128], ["::1", 128], ["fc00::", 7], ["fe80::", 10]] as const) LOCAL.addSubnet(net, prefix, "ipv6")

/** Why this use of a web tool is refused, or null when it may go. Only a page's address is judged: a search goes to
 *  Anthropic's own search, not to an address Claude gives. */
export function webRefusal(toolName: string, input: Record<string, unknown>): string | null {
  if (toolName !== "WebFetch") return null
  let url: URL
  try {
    url = new URL(String(input.url))
  } catch {
    return "That is not a web address."
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return "Only http and https pages can be read."
  // the URL parser writes every form of a number address as the plain one (127.1, 2130706433 → 127.0.0.1)
  const host = url.hostname.replace(/^\[|\]$/g, "")
  const ip = isIP(host)
  if ((ip && LOCAL.check(host, ip === 4 ? "ipv4" : "ipv6")) || host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local"))
    return "Pages on this computer or its local network cannot be read."
  return null
}
