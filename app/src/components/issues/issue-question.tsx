import { Badge } from "@/components/ui/badge"

import { CLOSED_LABEL, type Issue } from "./types"

const MEMO_KIND = { meaning: "Meaning", fact: "Fact", wording: "Wording" } as const
const day = (at: string) => new Date(`${at}T00:00:00`).toLocaleDateString("en", { month: "short", day: "numeric" })

/** What an issue asks, read before its paragraph is: the thing to be judged, in a line or two, and under it what kind
 *  of thing it is and since when. */
export function IssueQuestion({ issue }: { issue: Issue }) {
  return (
    <div data-issue-question className="flex flex-col gap-2.5 px-4 pt-3 pb-5">
      <p className="text-lg leading-snug font-medium">{issue.title}</p>
      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        {issue.memoKind && <Badge variant="outline" className="font-normal">{MEMO_KIND[issue.memoKind]}</Badge>}
        {issue.external && <Badge variant="outline" className="font-normal">For the editor</Badge>}
        {issue.closed && <Badge variant="secondary" className="font-normal">{CLOSED_LABEL[issue.closed]}</Badge>}
        <span>{day(issue.at)}</span>
      </div>
    </div>
  )
}
