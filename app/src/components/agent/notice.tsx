import { Alert02Icon, Idea01Icon, InformationCircleIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { cn } from "cn"

import { Marker, MarkerContent, MarkerIcon } from "@/components/ui/marker"
import type { NoticeLevel } from "@/lib/notices"

const ICONS = { notice: InformationCircleIcon, suggestion: Idea01Icon, warning: Alert02Icon }

/** A line Claude Code puts in the conversation (system/informational), as plain text where it was said: shadcn's
 *  marker. As the SDK asks: a notice quiet, a suggestion or a warning more seen; what it keeps to its own transcript
 *  view ("info"), not at all. */
export function Notice({ level, content }: { level: NoticeLevel; content: string }) {
  if (level === "info") return null
  return (
    // over more than a line, the icon stays by the first
    <Marker data-item="notice" data-level={level} className={cn("items-start", level !== "notice" && "text-foreground")}>
      <MarkerIcon className="mt-0.5">
        <HugeiconsIcon icon={ICONS[level]} strokeWidth={2} />
      </MarkerIcon>
      <MarkerContent className="whitespace-pre-wrap">{content}</MarkerContent>
    </Marker>
  )
}
