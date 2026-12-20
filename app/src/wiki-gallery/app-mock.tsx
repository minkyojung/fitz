import { Book02Icon, DocumentValidationIcon, Notebook01Icon, SidebarRightIcon, TextFontIcon, TranslateIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useState } from "react"

import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import { Separator } from "@/components/ui/separator"
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarTrigger,
} from "@/components/ui/sidebar"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { InboxItem, Wiki, WikiEntry } from "@/components/wiki/types"
import { type Trail, WikiBrowser, WikiPanel } from "@/components/wiki/wiki-pages"

/** The app as it will be with the wiki in it, laid out as App.tsx lays it out: the sidebar, the header, the book, and the
 *  panel on the right — Claude's now, with Wiki beside it. A frame of its own: the transform keeps the sidebar, which is
 *  fixed to the window in the app, inside it. */
export function AppMock({ wiki, onAdd, onDiscard }: { wiki: Wiki; onAdd: (item: InboxItem) => void; onDiscard: (item: InboxItem) => void }) {
  const [at, setAt] = useState<"chapter" | "wiki">("chapter")
  const [panel, setPanel] = useState<"wiki" | "claude" | null>("wiki")
  const rows = paragraphs(wiki)
  const [focused, setFocused] = useState(rows[0]?.segmentId)
  // each place keeps its own layer: going to the wiki and back does not lose where the panel was
  const [panelTrail, setPanelTrail] = useState<Trail>([])
  const [browserTrail, setBrowserTrail] = useState<Trail>([])
  const pages = { wiki, onAdd, onDiscard }

  return (
    <div className="h-[880px] overflow-hidden rounded-xl border [transform:translateZ(0)]">
      <SidebarProvider className="h-full min-h-0">
        <Sidebar variant="inset">
          <SidebarHeader>
            <div className="flex items-center gap-2 p-2">
              <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                <HugeiconsIcon icon={Book02Icon} strokeWidth={2} className="size-4" />
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">The book</span>
                <span className="truncate text-xs">Its author</span>
              </div>
            </div>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarGroupLabel>Stage</SidebarGroupLabel>
              <SidebarMenu>
                <SidebarMenuItem><SidebarMenuButton><HugeiconsIcon icon={DocumentValidationIcon} strokeWidth={2} /><span>Review</span></SidebarMenuButton></SidebarMenuItem>
                <SidebarMenuItem><SidebarMenuButton isActive={at === "chapter"}><HugeiconsIcon icon={TranslateIcon} strokeWidth={2} /><span>Translate</span></SidebarMenuButton></SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroup>
            <SidebarGroup>
              <SidebarGroupLabel>Reference</SidebarGroupLabel>
              <SidebarMenu>
                <SidebarMenuItem><SidebarMenuButton><HugeiconsIcon icon={TextFontIcon} strokeWidth={2} /><span>Glossary</span></SidebarMenuButton></SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton isActive={at === "wiki"} onClick={() => setAt("wiki")}>
                    <HugeiconsIcon icon={Notebook01Icon} strokeWidth={2} />
                    <span>Wiki</span>
                  </SidebarMenuButton>
                  {wiki.inbox.length > 0 && <SidebarMenuBadge title="To review">{wiki.inbox.length}</SidebarMenuBadge>}
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroup>
            <SidebarGroup>
              <SidebarGroupLabel>Chapters</SidebarGroupLabel>
              <SidebarMenu>
                {[5, 6, 7].map((n) => (
                  <SidebarMenuItem key={n}>
                    <SidebarMenuButton isActive={at === "chapter" && n === 6} onClick={() => n === 6 && setAt("chapter")}>
                      <span>Chapter {n}</span>
                    </SidebarMenuButton>
                    <SidebarMenuBadge>{n === 6 ? "52/70" : n === 5 ? "28/28" : "1/23"}</SidebarMenuBadge>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroup>
          </SidebarContent>
        </Sidebar>
        <SidebarInset className="min-w-0 overflow-hidden">
          <ResizablePanelGroup orientation="horizontal">
            <ResizablePanel id="book" minSize="40%" className="flex flex-col">
              <header className="flex h-12 shrink-0 items-center gap-2 px-4">
                <SidebarTrigger className="-ml-1" />
                <Separator orientation="vertical" className="mr-2 data-vertical:h-4 data-vertical:self-auto" />
                <Breadcrumb>
                  <BreadcrumbList>
                    <BreadcrumbItem>The book</BreadcrumbItem>
                    <BreadcrumbSeparator />
                    <BreadcrumbItem><BreadcrumbPage>{at === "wiki" ? "Wiki" : "Chapter 6"}</BreadcrumbPage></BreadcrumbItem>
                  </BreadcrumbList>
                </Breadcrumb>
                <Button variant="ghost" size="icon-sm" className="ml-auto" aria-label="Side panel" aria-pressed={!!panel} onClick={() => setPanel(panel ? null : "wiki")}>
                  <HugeiconsIcon icon={SidebarRightIcon} strokeWidth={2} />
                </Button>
              </header>
              <div className="min-h-0 flex-1 overflow-y-auto">
                {at === "wiki" ? (
                  <div className="mx-auto flex max-w-2xl flex-col gap-4 px-6 pb-10">
                    <h1 className="text-lg font-medium">Wiki</h1>
                    <WikiBrowser {...pages} trail={browserTrail} onTrail={setBrowserTrail} />
                  </div>
                ) : (
                  <ChapterMock
                    wiki={wiki}
                    rows={rows}
                    focused={focused}
                    onFocus={(segmentId) => {
                      setFocused(segmentId)
                      setPanelTrail([])
                    }}
                    onName={(entry, segmentId) => {
                      setFocused(segmentId)
                      setPanel("wiki")
                      setPanelTrail([{ at: "entry", id: entry.id }])
                    }}
                  />
                )}
              </div>
            </ResizablePanel>
            {panel && (
              <>
                <ResizableHandle />
                <ResizablePanel id="side" defaultSize="360px" minSize="300px" maxSize="45%">
                  <Tabs value={panel} onValueChange={(value) => setPanel(value as "wiki" | "claude")} className="h-full gap-0">
                    <div className="flex h-12 shrink-0 items-center px-3">
                      <TabsList>
                        <TabsTrigger value="wiki">Wiki</TabsTrigger>
                        <TabsTrigger value="claude">Claude</TabsTrigger>
                      </TabsList>
                    </div>
                    {/* it stays on the paragraph being translated, while the wiki is looked through too */}
                    <TabsContent value="wiki" className="min-h-0 overflow-y-auto px-4 pb-6">
                      {focused !== undefined && (
                        <WikiPanel {...pages} trail={panelTrail} onTrail={setPanelTrail} paragraph={focused} entryIds={rows.find((r) => r.segmentId === focused)?.entryIds ?? []} />
                      )}
                    </TabsContent>
                    <TabsContent value="claude">
                      <Empty>
                        <EmptyHeader>
                          <EmptyTitle>Claude</EmptyTitle>
                          <EmptyDescription>The assistant panel, as it is now.</EmptyDescription>
                        </EmptyHeader>
                      </Empty>
                    </TabsContent>
                  </Tabs>
                </ResizablePanel>
              </>
            )}
          </ResizablePanelGroup>
        </SidebarInset>
      </SidebarProvider>
    </div>
  )
}

interface Row { segmentId: number; entryIds: number[] }

/** Three paragraphs the wiki has most to say of: their numbers and the entries their facts name. */
function paragraphs(wiki: Wiki): Row[] {
  const named = new Map<number, Set<number>>()
  for (const fact of wiki.facts)
    for (const e of fact.evidence)
      if (e.kind === "book") named.set(e.segmentId, new Set([...(named.get(e.segmentId) ?? []), ...fact.entryIds]))
  const withNames = (ids: Set<number>) => [...ids].filter((id) => wiki.entries.find((e) => e.id === id)?.names.length)
  return [...named]
    .map(([segmentId, ids]) => ({ segmentId, entryIds: withNames(ids) }))
    .filter((row) => row.entryIds.length >= 2)
    .sort((a, b) => b.entryIds.length - a.entryIds.length || a.segmentId - b.segmentId)
    .slice(0, 3)
    .sort((a, b) => a.segmentId - b.segmentId)
}

/** A chapter in Translate: the source on the left, the translation on the right. The sentences are made up around the
 *  wiki's names: the book's words are not shown here. Clicking a paragraph is starting to work on it; clicking a name
 *  opens it in the panel. */
function ChapterMock({ wiki, rows, focused, onFocus, onName }: {
  wiki: Wiki
  rows: Row[]
  focused?: number
  onFocus: (segmentId: number) => void
  onName: (entry: WikiEntry, segmentId: number) => void
}) {
  const entry = (id: number) => wiki.entries.find((e) => e.id === id)!
  return (
    <div className="flex flex-col px-4 pb-8">
      <h1 className="py-2 text-lg font-medium">Chapter 6</h1>
      <p className="pb-3 text-sm text-muted-foreground">Click a paragraph to work on it; click an underlined name. (Made-up sentences: the book's words are not shown here.)</p>
      {rows.map((row) => {
        const named = row.entryIds.map(entry)
        const name = (e: WikiEntry) => (
          <button
            key={e.id}
            type="button"
            className="underline decoration-muted-foreground/60 decoration-dotted underline-offset-4 hover:decoration-foreground"
            onClick={(event) => {
              event.stopPropagation()
              onName(e, row.segmentId)
            }}
          >
            {e.names[0]}
          </button>
        )
        return (
          <div
            key={row.segmentId}
            data-focused={row.segmentId === focused || undefined}
            onClick={() => onFocus(row.segmentId)}
            className="grid grid-cols-2 gap-6 rounded-xl px-3 py-4 data-focused:bg-muted/60"
          >
            <p className="reading leading-7">
              <span className="mr-1 text-sm text-muted-foreground">¶{row.segmentId}</span>
              In those days {named.slice(0, -1).map((e, i) => <span key={e.id}>{i > 0 && ", "}{name(e)}</span>)} and {name(named.at(-1)!)} were often spoken of together.
            </p>
            <p className="reading leading-7">그 무렵 {named.map((e) => e.name).join(", ")}의 이름은 자주 함께 오르내렸다.</p>
          </div>
        )
      })}
    </div>
  )
}
