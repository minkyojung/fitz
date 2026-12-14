import { ArrowRight01Icon, Search01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useState } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { Item, ItemActions, ItemContent, ItemDescription, ItemGroup, ItemTitle } from "@/components/ui/item"

import { EntryDetail } from "./entry-detail"
import { ReviewList } from "./review-list"
import { type EntryKind, factsOf, type InboxItem, type Wiki, type WikiEntry } from "./types"

/** A page a layer in: an entry, or the things to review. */
export type WikiPage = { at: "entry"; id: string } | { at: "review" }

/** The way taken from the first layer, the page shown last: going from entry to entry adds to it, Back takes one off.
 *  Empty is the first layer. */
export type Trail = WikiPage[]

interface Pages {
  wiki: Wiki
  trail: Trail
  onTrail: (trail: Trail) => void
  onAdd: (item: InboxItem) => void
  onDiscard: (item: InboxItem) => void
}

/** The wiki beside the paragraph being translated: who and what the paragraph names, and from there anywhere the
 *  wiki leads. What waits to be reviewed is the Wiki page's, not here: one place for it. */
export function WikiPanel({ paragraph, entryIds, ...pages }: Pages & { paragraph: number; entryIds: string[] }) {
  const { wiki, trail, onTrail } = pages
  if (trail.length) return <Inner {...pages} first="In this paragraph" />
  const named = entryIds.map((id) => wiki.entries.find((e) => e.id === id)).filter((e) => !!e)
  return (
    <div className="flex flex-col gap-3">
      <h2 className="text-sm font-medium">In this paragraph <span className="font-normal text-muted-foreground">· ¶{paragraph}</span></h2>
      {named.length === 0 ? (
        <p className="text-sm text-muted-foreground">No one the wiki knows is named here.</p>
      ) : (
        <ItemGroup className="gap-1">
          {named.map((entry) => <EntryRow key={entry.id} entry={entry} onOpen={() => onTrail([{ at: "entry", id: entry.id }])} />)}
        </ItemGroup>
      )}
    </div>
  )
}

const KIND_ORDER: EntryKind[] = ["person", "org", "place", "event", "other", "work"]
const KIND_PLURAL: Record<EntryKind, string> = { person: "People", org: "Organizations", place: "Places", event: "Events", other: "Things", work: "Works" }
/** How many of a kind the first layer shows before “Show all”. */
const FIRST = 4

/** The whole wiki, from the sidebar: a search; and by kind, the ones the book says most of, then the rest on asking. */
export function WikiBrowser(pages: Pages) {
  const { wiki, trail, onTrail } = pages
  const [find, setFind] = useState("")
  const [opened, setOpened] = useState<Set<EntryKind>>(new Set())
  if (trail.length) return <Inner {...pages} first="Wiki" />
  const open = (entry: WikiEntry) => onTrail([{ at: "entry", id: entry.id }])
  const needle = find.trim().toLowerCase()
  const byWeight = [...wiki.entries].sort((a, b) => factsOf(wiki, b.id).length - factsOf(wiki, a.id).length)
  const found = needle ? byWeight.filter((e) => `${e.name} ${e.names.join(" ")}`.toLowerCase().includes(needle)) : []

  return (
    <div className="flex flex-col gap-6">
      <InputGroup>
        <InputGroupAddon><HugeiconsIcon icon={Search01Icon} strokeWidth={2} /></InputGroupAddon>
        <InputGroupInput aria-label="Find a name" placeholder="Find a name" value={find} onChange={(event) => setFind(event.target.value)} />
      </InputGroup>
      {needle ? (
        found.length === 0 ? <p className="text-sm text-muted-foreground">No name matches.</p> : <ItemGroup className="gap-1">{found.map((e) => <EntryRow key={e.id} entry={e} onOpen={() => open(e)} />)}</ItemGroup>
      ) : (
        <>
          <ToReview wiki={wiki} onOpen={() => onTrail([{ at: "review" }])} />
          {KIND_ORDER.map((kind) => {
            const ofKind = byWeight.filter((e) => e.kind === kind)
            if (!ofKind.length) return null
            const all = opened.has(kind)
            return (
              <section key={kind} data-kind={kind} className="flex flex-col gap-2">
                <h2 className="text-sm font-medium">{KIND_PLURAL[kind]} <span className="font-normal text-muted-foreground">· {ofKind.length}</span></h2>
                <div className="grid grid-cols-2 gap-2">
                  {ofKind.slice(0, FIRST).map((e) => <EntryRow key={e.id} entry={e} onOpen={() => open(e)} />)}
                </div>
                {ofKind.length > FIRST && (
                  all ? (
                    <div className="flex flex-wrap gap-1.5">
                      {ofKind.slice(FIRST).map((e) => <Button key={e.id} variant="outline" size="sm" onClick={() => open(e)}>{e.name}</Button>)}
                    </div>
                  ) : (
                    <Button variant="link" size="sm" className="self-start px-0" onClick={() => setOpened(new Set([...opened, kind]))}>Show all {ofKind.length}</Button>
                  )
                )}
              </section>
            )
          })}
        </>
      )}
    </div>
  )
}

/** A layer in from either: the last page of the trail. Back names where it goes. */
function Inner({ wiki, trail, onTrail, onAdd, onDiscard, first }: Pages & { first: string }) {
  const page = trail.at(-1)!
  const before = trail.at(-2)
  const back = before?.at === "entry" ? (wiki.entries.find((e) => e.id === before.id)?.name ?? first) : before?.at === "review" ? "To review" : first
  const onBack = () => onTrail(trail.slice(0, -1))
  if (page.at === "review") return <ReviewList wiki={wiki} back={back} onBack={onBack} onAdd={onAdd} onDiscard={onDiscard} />
  const entry = wiki.entries.find((e) => e.id === page.id)
  return entry ? <EntryDetail key={entry.id} entry={entry} wiki={wiki} back={back} onBack={onBack} onOpen={(id) => onTrail([...trail, { at: "entry", id }])} /> : null
}

/** One entry: its name, and who or what it is. */
function EntryRow({ entry, onOpen }: { entry: WikiEntry; onOpen: () => void }) {
  return (
    <Item variant="outline" size="sm" render={<button type="button" onClick={onOpen} />} className="items-start text-left">
      <ItemContent>
        <ItemTitle>{entry.name}</ItemTitle>
        {entry.summary && <ItemDescription className="line-clamp-2">{entry.summary}</ItemDescription>}
      </ItemContent>
      <ItemActions><HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={2} className="size-4 text-muted-foreground" /></ItemActions>
    </Item>
  )
}

/** The way in to what waits to be reviewed; nothing at all when nothing waits. */
function ToReview({ wiki, onOpen }: { wiki: Wiki; onOpen: () => void }) {
  if (wiki.inbox.length === 0) return null
  return (
    <Item variant="muted" size="sm" render={<button type="button" onClick={onOpen} />} className="text-left">
      <ItemContent>
        <ItemTitle>To review <Badge>{wiki.inbox.length}</Badge></ItemTitle>
        <ItemDescription>Found by Claude, not added yet</ItemDescription>
      </ItemContent>
      <ItemActions><HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={2} className="size-4 text-muted-foreground" /></ItemActions>
    </Item>
  )
}
