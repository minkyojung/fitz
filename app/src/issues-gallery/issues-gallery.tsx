import { Book02Icon, BubbleChatIcon, DocumentValidationIcon, InboxIcon, TextFontIcon, TranslateIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useEffect, useRef, useState } from "react"
import { toast } from "sonner"

import { DiffWords } from "@/components/diff-words"
import { IssueEvidence, type Evidence } from "@/components/issues/issue-evidence"
import { IssueList, KIND_ICON } from "@/components/issues/issue-list"
import { IssueQuestion } from "@/components/issues/issue-question"
import { IssueUses, type Use } from "@/components/issues/issue-uses"
import { MemoWords } from "@/components/tinted-words"
import { CLOSED_LABEL, CLOSING, ISSUE_KINDS, KIND_LABEL, shown, type Issue, type IssueKind } from "@/components/issues/types"
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { Kbd } from "@/components/ui/kbd"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import { Separator } from "@/components/ui/separator"
import { Sidebar, SidebarContent, SidebarGroup, SidebarGroupLabel, SidebarHeader, SidebarInset, SidebarMenu, SidebarMenuBadge, SidebarMenuButton, SidebarMenuItem, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"
import { Toaster } from "@/components/ui/sonner"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { useKeymap } from "@/hooks/use-keymap"

import { CHAPTERS, EARLIER, GLOSSARY, ISSUES, PARAGRAPHS } from "./sample"

// The issue list in the app's own frame, to be looked at and chosen before it is built in (docs/issues.md §8):
// `pnpm --dir app dev`, then /issues-gallery.html. Nothing here talks to a server: closing changes only this page.
export function IssuesGallery() {
  const [decisions, setDecisions] = useState<"with" | "without">("with")
  return (
    <div className="flex min-h-svh flex-col gap-4 p-6">
      <header className="flex flex-wrap items-center gap-x-6 gap-y-3">
        <h1 className="text-xl font-medium">Issues — gallery</h1>
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Closed tab</span>
          <Tabs value={decisions} onValueChange={(value) => setDecisions(value as "with" | "without")}>
            <TabsList>
              <TabsTrigger value="with">With memos done</TabsTrigger>
              <TabsTrigger value="without">Without</TabsTrigger>
            </TabsList>
          </Tabs>
        </div>
        <p className="basis-full text-sm text-muted-foreground">
          Click in the frame, then use the keys: <Kbd>J</Kbd> <Kbd>K</Kbd> next and previous, <Kbd>1</Kbd> mark done or seen, <Kbd>2</Kbd> leave as is, <Kbd>↩</Kbd> write in
          the translation, <Kbd>Esc</Kbd> back to the list. Invented sentences: the book's words are not shown here.
        </p>
      </header>
      <AppMock withDecisions={decisions === "with"} />
      <Toaster />
    </div>
  )
}

/** The app as it will be with Issues in it, laid out as App.tsx lays it out. A frame of its own: the transform keeps the
 *  sidebar, which is fixed to the window in the app, inside it. */
function AppMock({ withDecisions }: { withDecisions: boolean }) {
  const [all, setAll] = useState(ISSUES)
  /** The paragraph whose translation is being written in. */
  const [editing, setEditing] = useState<number | null>(null)
  const [tab, setTab] = useState<"open" | "closed">("open")
  const [kinds, setKinds] = useState<IssueKind[]>([...ISSUE_KINDS])
  // without the memos done, Closed holds only what was looked at or left as it is
  const issues = withDecisions ? all : all.filter((issue) => issue.closed !== "done")
  const rows = shown(issues, tab, kinds)
  const [selected, setSelected] = useState<string | null>(rows[0]?.key ?? null)
  const issue = rows.find((i) => i.key === selected) ?? null
  const chapterOf = (i: Issue) => CHAPTERS.find((c) => c.id === i.chapterId)!.title

  const move = (by: 1 | -1) => {
    if (!rows.length) return
    const index = rows.findIndex((i) => i.key === selected)
    setSelected(rows[Math.min(rows.length - 1, Math.max(0, index + by))]!.key)
  }
  const set = (key: string, to: Pick<Issue, "state" | "closed">) => setAll((was) => was.map((i) => (i.key === key ? { ...i, ...to } : i)))
  /** Close it the way its kind is closed, and go on to the next, as Linear's triage does. */
  const close = (which: Issue, key?: "1" | "2") => {
    const closing = CLOSING[which.kind]
    if (which.state !== "open" || (key && key !== closing.key)) return
    const index = rows.findIndex((i) => i.key === which.key)
    set(which.key, { state: "closed", closed: closing.closed })
    setSelected((rows[index + 1] ?? rows[index - 1])?.key ?? null)
    toast(`¶${which.segmentId}: ${CLOSED_LABEL[closing.closed].toLowerCase()}`, { action: { label: "Undo", onClick: () => { set(which.key, { state: "open", closed: undefined }); setSelected(which.key) } } })
  }
  const reopen = (which: Issue) => set(which.key, { state: "open", closed: undefined })

  // the list's keys, while nothing is being written: in the translation the keys are its own (useKeymap)
  useKeymap({
    j: () => move(1),
    k: () => move(-1),
    // the same keys while Korean is being typed (the app reads them by where the key is)
    ㅓ: () => move(1),
    ㅏ: () => move(-1),
    ArrowDown: () => move(1),
    ArrowUp: () => move(-1),
    Enter: () => issue && setEditing(issue.segmentId),
    1: () => issue && close(issue, "1"),
    2: () => issue && close(issue, "2"),
  })

  const list = (
    <IssueList
      issues={issues}
      chapters={CHAPTERS}
      tab={tab}
      onTab={(next) => { setTab(next); setSelected(shown(issues, next, kinds)[0]?.key ?? null) }}
      kinds={kinds}
      onKinds={setKinds}
      selected={selected}
      onSelect={setSelected}
      onOpen={(key) => { setSelected(key); setEditing(issues.find((i) => i.key === key)?.segmentId ?? null) }}
    />
  )
  return (
    <div className="h-[820px] overflow-hidden rounded-xl border [transform:translateZ(0)]">
      <SidebarProvider className="h-full min-h-0">
        <Sidebar variant="inset">
          <SidebarHeader>
            <div className="flex items-center gap-2 p-2">
              <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
                <HugeiconsIcon icon={Book02Icon} strokeWidth={2} className="size-4" />
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-medium">The Ledger</span>
                <span className="truncate text-xs">A. Writer</span>
              </div>
            </div>
          </SidebarHeader>
          <SidebarContent>
            <SidebarGroup>
              <SidebarMenu>
                <SidebarMenuItem><SidebarMenuButton><HugeiconsIcon icon={DocumentValidationIcon} strokeWidth={2} /><span>Review</span></SidebarMenuButton></SidebarMenuItem>
                <SidebarMenuItem><SidebarMenuButton><HugeiconsIcon icon={TranslateIcon} strokeWidth={2} /><span>Translate</span></SidebarMenuButton></SidebarMenuItem>
                <SidebarMenuItem>
                  <SidebarMenuButton isActive><HugeiconsIcon icon={InboxIcon} strokeWidth={2} /><span>Issues</span></SidebarMenuButton>
                  <SidebarMenuBadge title="Open issues" className="font-normal text-muted-foreground tabular-nums">{shown(issues, "open", ISSUE_KINDS).length}</SidebarMenuBadge>
                </SidebarMenuItem>
                <SidebarMenuItem><SidebarMenuButton><HugeiconsIcon icon={TextFontIcon} strokeWidth={2} /><span>Glossary</span></SidebarMenuButton></SidebarMenuItem>
                <SidebarMenuItem><SidebarMenuButton><HugeiconsIcon icon={BubbleChatIcon} strokeWidth={2} /><span>Chat</span></SidebarMenuButton></SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroup>
            <SidebarGroup>
              <SidebarGroupLabel>Chapters</SidebarGroupLabel>
              <SidebarMenu>
                {CHAPTERS.map((chapter) => (
                  <SidebarMenuItem key={chapter.id}>
                    <SidebarMenuButton><span>{chapter.title}</span></SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroup>
          </SidebarContent>
        </Sidebar>
        <SidebarInset className="min-w-0 overflow-hidden">
          <header className="flex h-12 shrink-0 items-center gap-2 px-4">
            <SidebarTrigger className="-ml-1" />
            <Separator orientation="vertical" className="mr-2 data-vertical:h-4 data-vertical:self-auto" />
            <Breadcrumb>
              <BreadcrumbList>
                <BreadcrumbItem>The Ledger</BreadcrumbItem>
                <BreadcrumbSeparator />
                <BreadcrumbItem><BreadcrumbPage>Issues</BreadcrumbPage></BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
          </header>
          <div className="min-h-0 flex-1">
            <ResizablePanelGroup orientation="horizontal" className="px-2 pb-2">
              <ResizablePanel id="list" defaultSize="32%" minSize="260px">{list}</ResizablePanel>
              {/* no line between the two: the handle is still there to drag, unseen */}
              <ResizableHandle className="w-2 bg-transparent" />
              <ResizablePanel id="chapter" minSize="40%">
                <div className="h-full rounded-xl bg-muted/40">
                  {issue ? (
                    <ChapterPane chosen={issue} title={chapterOf(issue)} issues={all} editing={editing} onEditing={setEditing} onClose={close} onReopen={reopen} />
                  ) : (
                    <Empty>
                      <EmptyHeader>
                        <EmptyTitle>No issue chosen</EmptyTitle>
                        <EmptyDescription>Choose one in the list.</EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  )}
                </div>
              </ResizablePanel>
            </ResizablePanelGroup>
          </div>
        </SidebarInset>
      </SidebarProvider>
    </div>
  )
}

/** How much of the chapter shows over and under the paragraph looked at, fading, in px: half a short paragraph. */
const PEEK = 64

/** The chapter an issue is in, beside the list: a stand-in for the app's own chapter (ChapterView), laid out as it is —
 *  a paragraph a row, its source on one side and its translation on the other, what belongs to the paragraph under
 *  them (the changed source under the source; its memos and what a check found under the translation). The whole
 *  chapter, to be read up and down; the chosen issue's paragraph brought up and lit; its translation
 *  written in where it stands. */
function ChapterPane({ chosen, title, issues, editing, onEditing, onClose, onReopen }: {
  chosen: Issue
  title: string
  /** Every issue of the book: a paragraph shows its own, open or closed. */
  issues: Issue[]
  editing: number | null
  onEditing: (segmentId: number | null) => void
  onClose: (issue: Issue) => void
  onReopen: (issue: Issue) => void
}) {
  const [targets, setTargets] = useState<Record<number, string>>({})
  const lit = useRef<HTMLElement | null>(null)
  const scroller = useRef<HTMLDivElement | null>(null)
  // The chapter is looked at through a window as tall as the chosen paragraph and half a paragraph more above and
  // below, where it fades: the paragraph is brought to its middle, and stays the window's measure as it is written in.
  // Scrolled, the chapter passes through the same window. (Not scrollIntoView: it would move the frame around too.)
  useEffect(() => {
    const row = lit.current
    const box = scroller.current
    if (!row || !box) return
    const fit = () => { box.style.height = `${row.offsetHeight + 2 * PEEK}px` }
    fit()
    box.scrollTop = row.offsetTop - PEEK
    const grown = new ResizeObserver(fit)
    grown.observe(row)
    return () => grown.disconnect()
  }, [chosen.segmentId])
  const closing = CLOSING[chosen.kind]
  const uses = usesOf(chosen)
  const ids = Object.keys(PARAGRAPHS).map(Number).filter((id) => PARAGRAPHS[id]!.chapterId === chosen.chapterId)
  return (
    <div data-chapter-pane className="flex h-full min-h-0 flex-col">
      <header className="flex h-10 shrink-0 items-center gap-2 pr-2 pl-4 text-xs">
        <HugeiconsIcon icon={KIND_ICON[chosen.kind]} strokeWidth={2} className="size-3.5 text-muted-foreground" />
        <span className="font-medium">{KIND_LABEL[chosen.kind]}</span>
        <span className="text-muted-foreground tabular-nums">¶{chosen.segmentId}</span>
        <span className="min-w-0 truncate text-muted-foreground">{title}</span>
        <span className="ml-auto flex shrink-0 items-center gap-1.5 text-muted-foreground"><Kbd>↩</Kbd> write</span>
        {/* how the issue is closed: one place, whichever paragraph is looked at */}
        {chosen.state === "open" ? (
          <Button size="sm" className="h-7 shrink-0 text-xs" onClick={() => onClose(chosen)}>{closing.label} <Kbd>{closing.key}</Kbd></Button>
        ) : (
          <Button size="sm" variant="outline" className="h-7 shrink-0 text-xs" onClick={() => onReopen(chosen)}>Reopen</Button>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
      <IssueQuestion issue={chosen} />
      <div ref={scroller} className="relative overflow-y-auto px-2" style={{ paddingBlock: PEEK, maskImage: `linear-gradient(to bottom, transparent, black ${PEEK}px, black calc(100% - ${PEEK}px), transparent)` }}>
        {ids.map((id) => {
          const paragraph = PARAGRAPHS[id]!
          const on = id === chosen.segmentId
          const target = targets[id] ?? paragraph.target
          // what the chosen issue points at is marked in its paragraph
          const words = on ? chosen.quote : undefined
          return (
            <article key={id} ref={on ? (el) => { lit.current = el } : undefined} data-segment-id={id} data-on={on || undefined} className="grid grid-cols-[minmax(0,1fr)_0.375rem_minmax(0,1fr)] gap-x-4 rounded-xl px-3 py-4 data-on:bg-background">
              <div lang="en" className="flex min-w-0 flex-col gap-2 text-sm">
                {/* a changed source as it changed: the words taken out struck through, the words put in marked */}
                <p className="reading">{on && chosen.kind === "source" && paragraph.was ? <DiffWords before={paragraph.was} after={paragraph.source} /> : <Marked text={paragraph.source} words={words} />}</p>
              </div>
              <span className={`mt-2 size-1.5 rounded-full ${target ? "bg-muted-foreground/50" : "bg-border"}`} />
              <div className="flex min-w-0 flex-col gap-2">
                {editing === id ? (
                  <div
                    key="editing"
                    data-side="target"
                    lang="ko"
                    contentEditable
                    suppressContentEditableWarning
                    ref={(el) => {
                      if (!el || document.activeElement === el) return
                      el.focus()
                      window.getSelection()?.selectAllChildren(el)
                      window.getSelection()?.collapseToEnd()
                    }}
                    className="reading outline-none"
                    onBlur={(event) => { const text = event.currentTarget.textContent ?? ""; setTargets((was) => ({ ...was, [id]: text })); onEditing(null) }}
                    onKeyDown={(event) => event.key === "Escape" && event.currentTarget.blur()}
                  >
                    {target ?? ""}
                  </div>
                ) : (
                  <div key="read" data-side="target" lang="ko" className={`reading cursor-text ${target ? "" : "text-muted-foreground"}`} onClick={() => onEditing(id)}>
                    {target ? <Marked text={target} words={words} /> : "Not translated"}
                  </div>
                )}
              </div>
            </article>
          )
        })}
      </div>
      <div className="mx-4 mt-6 flex flex-col gap-7 border-t pt-6 pb-8 empty:hidden">
        {uses.length > 0 && <IssueUses words={chosen.words!} form={GLOSSARY.find((t) => t.term === chosen.words!.toLowerCase())?.translation ?? null} uses={uses} />}
        <IssueEvidence evidence={evidenceOf(chosen, issues)} />
      </div>
      </div>
    </div>
  )
}

/** What the judgment of an issue is made with, read from the sample as the app would read it from the book. */
function evidenceOf(chosen: Issue, issues: Issue[]): Evidence[] {
  const paragraph = PARAGRAPHS[chosen.segmentId]!
  return [
    // the term the issue is about has its own table (usesOf): here, the paragraph's other terms
    { title: "Glossary", rows: GLOSSARY.filter((t) => t.term !== chosen.words?.toLowerCase() && paragraph.source.toLowerCase().includes(t.term)).map((t) => ({ key: t.term, text: <><span lang="en">{t.term}</span> → <span lang="ko">{t.translation}</span></> })) },
    { title: "Decided here before", rows: issues.filter((i) => i.segmentId === chosen.segmentId && i.key !== chosen.key && i.closed === "done").map((i) => ({ key: i.key, lead: day(i.at), text: i.title })) },
    { title: "Earlier translations", rows: chosen.kind === "source" ? (EARLIER[chosen.segmentId] ?? []).map((e) => ({ key: e.at, lead: day(e.at), text: e.target, lang: "ko" as const })) : [] },
  ]
}
/** Where the book has the words the issue is about, its own paragraph among them: nothing, where it is nowhere else. */
function usesOf(chosen: Issue): Use[] {
  const words = chosen.words?.toLowerCase()
  if (!words) return []
  const uses = Object.entries(PARAGRAPHS).filter(([, p]) => p.source.toLowerCase().includes(words)).map(([id, p]) => ({ segmentId: Number(id), source: p.source, target: p.target, here: Number(id) === chosen.segmentId }))
  return uses.length > 1 ? uses : []
}
const day = (at: string) => new Date(`${at}T00:00:00`).toLocaleDateString("en", { month: "short", day: "numeric" })

/** A text with the words an issue is on marked in it, where it has them. */
function Marked({ text, words }: { text: string; words?: string }) {
  const from = words ? text.indexOf(words) : -1
  if (from < 0) return text
  return <>{text.slice(0, from)}<MemoWords>{words}</MemoWords>{text.slice(from + words!.length)}</>
}
