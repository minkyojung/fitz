import { ArrowLeft01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"

import { Said } from "./entry-detail"
import { type InboxItem, TAG_LABEL, type Wiki } from "./types"

/** What Claude found and the translator has not looked at: each with what it would add, and Add or Discard. */
export function ReviewList({ wiki, back, onBack, onAdd, onDiscard }: {
  wiki: Wiki
  back: string
  onBack: () => void
  onAdd: (item: InboxItem) => void
  onDiscard: (item: InboxItem) => void
}) {
  return (
    <div className="flex flex-col gap-4">
      <Button variant="ghost" size="sm" className="-ml-2 self-start" onClick={onBack}>
        <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={2} />
        {back}
      </Button>
      <h2 className="text-xl font-medium">To review</h2>
      {wiki.inbox.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Nothing to review</EmptyTitle>
            <EmptyDescription>What Claude finds waits here until you add it or discard it.</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <ul className="flex flex-col">
          {wiki.inbox.map((item) => {
            const fact = item.kind === "fact" ? item.fact : wiki.facts.find((f) => f.id === item.factId)
            return (
              <li key={item.id} data-inbox={item.id} className="flex flex-col gap-3 border-t py-4">
                <span className="text-sm text-muted-foreground">{item.kind === "fact" ? "A new fact" : "A source for this fact"}</span>
                <p className="leading-6">
                  {fact?.date && <span className="mr-2 text-muted-foreground tabular-nums">{fact.date.slice(0, 4)}</span>}
                  {fact?.text}
                </p>
                {item.kind === "fact"
                  ? item.fact.evidence.map((e, i) => <Said key={i} evidence={e} wiki={wiki} />)
                  : <Said evidence={{ kind: "source", sourceId: item.sourceId, quote: item.quote }} wiki={wiki} />}
                {item.kind === "source" && (
                  <p className="text-sm text-muted-foreground">
                    {item.reading}
                    {item.tag && <Badge variant={item.tag === "differs" ? "destructive" : "secondary"} className="ml-2 align-middle">{TAG_LABEL[item.tag]}</Badge>}
                  </p>
                )}
                <div className="flex gap-2">
                  <Button size="sm" onClick={() => onAdd(item)}>Add</Button>
                  <Button size="sm" variant="outline" onClick={() => onDiscard(item)}>Discard</Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
