import { Alert02Icon, ArrowDown01Icon, ArrowRight01Icon, Comment01Icon, Exchange01Icon, FilterHorizontalIcon, Note01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useEffect, useRef, useState } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Item, ItemMedia } from "@/components/ui/item"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"

import { CLOSED_LABEL, ISSUE_KINDS, KIND_LABEL, shown, type Issue, type IssueKind } from "./types"

export const KIND_ICON: Record<IssueKind, typeof Comment01Icon> = { memo: Comment01Icon, source: Exchange01Icon, note: Note01Icon, check: Alert02Icon }
const MEMO_KIND = { meaning: "Meaning", fact: "Fact", wording: "Wording" } as const
const TAB = "h-7 flex-none px-2 text-xs data-active:bg-muted dark:data-active:bg-muted"
const day = (at: string) => new Date(`${at}T00:00:00`).toLocaleDateString("en", { month: "short", day: "numeric" })

/** The issues of a book, as Linear lists a team's: open or closed, of the kinds chosen, a group a chapter with its
 *  count, each a line — what kind, which paragraph, what it says. One is chosen; choosing and opening are told. */
export function IssueList({ issues, chapters, tab, onTab, kinds, onKinds, selected, onSelect, onOpen }: {
  /** Every issue, in the book's order. */
  issues: Issue[]
  chapters: { id: number; title: string }[]
  tab: "open" | "closed"
  onTab: (tab: "open" | "closed") => void
  kinds: IssueKind[]
  onKinds: (kinds: IssueKind[]) => void
  selected: string | null
  onSelect: (key: string) => void
  /** Write in its paragraph. */
  onOpen: (key: string) => void
}) {
  const rows = shown(issues, tab, kinds)
  const [shut, setShut] = useState<ReadonlySet<number>>(new Set())
  const chosen = useRef<HTMLElement | null>(null)
  // the one chosen by a key stays in sight (in braces: scrollIntoView may answer with a promise, which is no cleanup)
  useEffect(() => {
    chosen.current?.scrollIntoView({ block: "nearest" })
  }, [selected])
  const count = (which: "open" | "closed") => shown(issues, which, ISSUE_KINDS).length
  return (
    <div data-issue-list className="@container flex h-full min-h-0 flex-col">
      <div className="flex h-10 shrink-0 items-center gap-2 px-3">
        <Tabs value={tab} onValueChange={(value) => onTab(value as "open" | "closed")}>
          <TabsList className="gap-0.5 bg-transparent p-0 group-data-horizontal/tabs:h-7">
            <TabsTrigger value="open" className={TAB}>Open <span className="font-normal text-muted-foreground tabular-nums">{count("open")}</span></TabsTrigger>
            <TabsTrigger value="closed" className={TAB}>Closed <span className="font-normal text-muted-foreground tabular-nums">{count("closed")}</span></TabsTrigger>
          </TabsList>
        </Tabs>
        <Popover>
          <PopoverTrigger render={<Button variant="ghost" size="sm" className="ml-auto h-7 gap-1.5 px-2 text-xs text-muted-foreground" />}>
            <HugeiconsIcon icon={FilterHorizontalIcon} strokeWidth={2} className="size-3.5" />
            Filter
            {kinds.length < ISSUE_KINDS.length && <span className="text-foreground tabular-nums">{kinds.length}</span>}
          </PopoverTrigger>
          <PopoverContent align="end" className="w-56 gap-0 rounded-xl p-1.5">
            {ISSUE_KINDS.map((kind) => {
              const on = kinds.includes(kind)
              return (
                <label key={kind} className="flex items-center gap-2.5 rounded-lg px-2 py-1.5 text-sm hover:bg-muted">
                  {/* none chosen would show nothing: the last one stays */}
                  <Checkbox checked={on} disabled={on && kinds.length === 1} onCheckedChange={(next) => onKinds(ISSUE_KINDS.filter((k) => (k === kind ? next : kinds.includes(k))))} />
                  <HugeiconsIcon icon={KIND_ICON[kind]} strokeWidth={2} className="size-3.5 text-muted-foreground" />
                  {KIND_LABEL[kind]}
                </label>
              )
            })}
          </PopoverContent>
        </Popover>
      </div>
      {rows.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{tab === "open" ? "No open issues" : "Nothing closed yet"}</EmptyTitle>
            <EmptyDescription>{tab === "open" ? "Nothing in the book waits for you." : "What you settle is kept here."}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-4">
          {chapters.map((chapter) => {
            const inChapter = rows.filter((issue) => issue.chapterId === chapter.id)
            if (!inChapter.length) return null
            // a group shut opens for the one chosen in it
            const open = !shut.has(chapter.id) || inChapter.some((issue) => issue.key === selected)
            return (
              <Collapsible key={chapter.id} open={open} onOpenChange={(next) => setShut((was) => { const now = new Set(was); if (next) now.delete(chapter.id); else now.add(chapter.id); return now })}>
                <CollapsibleTrigger className="sticky top-0 z-10 flex w-full items-center gap-2 rounded-lg bg-muted/70 px-2 py-1.5 text-left text-xs font-medium backdrop-blur">
                  <HugeiconsIcon icon={open ? ArrowDown01Icon : ArrowRight01Icon} strokeWidth={2} className="size-3.5 text-muted-foreground" />
                  <span className="truncate">{chapter.title}</span>
                  <span className="font-normal text-muted-foreground tabular-nums">{inChapter.length}</span>
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <div role="list" className="flex flex-col py-1">
                    {inChapter.map((issue) => {
                      const isChosen = issue.key === selected
                      return (
                        <Item
                          key={issue.key}
                          size="xs"
                          role="listitem"
                          render={<button type="button" ref={isChosen ? (el) => { chosen.current = el } : undefined} />}
                          data-issue={issue.key}
                          data-chosen={isChosen || undefined}
                          aria-current={isChosen ? "true" : undefined}
                          className="flex-nowrap gap-2.5 rounded-lg px-2 py-1.5 text-left hover:bg-muted/50 data-chosen:bg-muted"
                          onClick={() => onSelect(issue.key)}
                          onDoubleClick={() => onOpen(issue.key)}
                          // on a row clicked, ↩ still writes in its paragraph: it does not press the row again
                          onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); onOpen(issue.key) } }}
                        >
                          <ItemMedia variant="icon" title={KIND_LABEL[issue.kind]} className="text-muted-foreground">
                            <HugeiconsIcon icon={KIND_ICON[issue.kind]} strokeWidth={2} />
                          </ItemMedia>
                          <span className="w-10 shrink-0 text-xs text-muted-foreground tabular-nums">¶{issue.segmentId}</span>
                          <span className="min-w-0 flex-1 truncate">{issue.title}</span>
                          {issue.memoKind && <Badge variant="outline" className="hidden shrink-0 font-normal @lg:inline-flex">{MEMO_KIND[issue.memoKind]}</Badge>}
                          {issue.closed && <Badge variant="secondary" className="shrink-0 font-normal">{CLOSED_LABEL[issue.closed]}</Badge>}
                          <span className="hidden w-12 shrink-0 text-right text-xs text-muted-foreground tabular-nums @lg:inline">{day(issue.at)}</span>
                        </Item>
                      )
                    })}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            )
          })}
        </div>
      )}
    </div>
  )
}
