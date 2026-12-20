import { ArrowExpand01Icon, ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useCallback, useEffect, useEffectEvent, useRef, useState, useTransition, type ReactNode } from "react"
import { cn } from "cn"
import { usePanelRef } from "react-resizable-panels"
import { toast } from "sonner"

import type { Place } from "@shared/live-protocol.ts"
import type { Book, Middle, Page, Result, Settings, Stage, View } from "@shared/protocol.ts"

import { ConversationStatus, ConversationTitle } from "@/components/agent/conversation-header"
import { AppSidebar } from "@/components/app-sidebar"
import { Boundary } from "@/components/boundary"
import { ChapterView, loadChapter, type ChapterPlace } from "@/components/chapter-view"
import { ChatView } from "@/components/chat-view"
import { GlossaryView } from "@/components/glossary-view"
import { LoadError } from "@/components/load-error"
import { PanelButton, WatchConversation } from "@/components/panel-button"
import { ReviewView } from "@/components/review-view"
import { SettingsDialog } from "@/components/settings-dialog"
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import { SidebarInset, SidebarProvider, SidebarTrigger, useSidebar } from "@/components/ui/sidebar"
import { hello, request } from "@/data/api"
import { useBookUndo } from "@/hooks/use-book-undo"
import { keptDraft, useChat } from "@/hooks/use-claude"
import { DraftsContext, newDraftStore } from "@/hooks/use-drafts"
import { useKept, type Keep } from "@/hooks/use-kept"
import { useLive } from "@/hooks/use-live"
import { useLoad } from "@/hooks/use-load"
import { useScrollKeys } from "@/hooks/use-scroll-keys"
import type { ConversationStatus as Status } from "@/lib/conversation-status"
import { cacheOf } from "@/lib/chapter-cache"
import { canBack, canForward, historyOf, leave, replace, step, visit, type History } from "@/lib/nav-history"
import { atTop, onScreen } from "@/lib/on-screen"
import { settingsSaver } from "@/lib/settings-saver"

/** How wide Claude's panel is until it is dragged. */
const CLAUDE_WIDTH = 384
/** How much of the review screen's width the scan takes until it is dragged, in percent. */
const SCAN_SIZE = 45
/** How long the chapter is still before where it is scrolled to is kept: a scroll is many events. */
const SCROLL_MS = 300
/** How long word of the book's changes is gathered before the page asks again: short enough not to be seen. */
const CHANGES_MS = 50

export function App() {
  // The book changed (a save, an undo): everything on screen is asked for again. The server holds the book; the page
  // holds only what it was last told.
  const [changes, setChanges] = useState(0)
  // Word of a change comes twice at once — from what saved it, and from the server — and Claude's undo says each of
  // its changes on its own: what comes within CHANGES_MS of the first is one change, asked for once.
  const pending = useRef<number | null>(null)
  const bookChanged = useCallback(() => {
    if (pending.current !== null) return
    pending.current = window.setTimeout(() => {
      pending.current = null
      setChanges((n) => n + 1)
    }, CHANGES_MS)
  }, [])
  useBookUndo(bookChanged)
  // What no change to the book touches — its title, its scanned pages, the settings — is asked for once, and again only
  // when the page may have missed something: the connection dropped, or the server is another boot (its protocol too).
  const fixed = useRef<{ book: Book; pages: Page[]; settings: Settings } | null>(null)
  // another window, or Claude, changed it: the server says so
  useLive((missed) => {
    if (missed) fixed.current = null
    bookChanged()
  })
  // hello first: a server of another protocol is asked nothing else
  const loaded = useLoad("book", async (signal) => {
    const known = fixed.current
    if (!known) await hello(signal)
    const [{ book, pages, settings }, chapters, glossary] = await Promise.all([
      known ?? Promise.all([request("getBook", {}, signal), request("listPages", {}, signal), request("getSettings", {}, signal)]).then(([book, pages, settings]) => ({ book, pages, settings })),
      request("listChapters", {}, signal),
      request("listGlossary", {}, signal),
    ])
    fixed.current = { book, pages, settings }
    return { book, chapters, pages, glossary, settings }
  }, changes)
  // What is kept of how the window was left goes to the server one save at a time (settings-saver.ts), and into the
  // settings held here, which the window is drawn from again after a load that failed. Only what differs from those goes:
  // what is kept as the page goes is mostly what was kept already.
  const [saver] = useState(() => settingsSaver(
    (some, keepalive) => request("saveSettings", some, undefined, keepalive),
    (e) => toast.error("How the window was left was not kept", { id: "keep", description: e instanceof Error ? e.message : String(e) }),
  ))
  const keep = useCallback<Keep>((some) => {
    const held = fixed.current?.settings
    const changed = held ? Object.fromEntries(Object.entries(some).filter(([key, value]) => JSON.stringify(value) !== JSON.stringify(held[key as keyof Settings]))) : some
    if (Object.keys(changed).length === 0) return
    if (fixed.current) fixed.current.settings = { ...fixed.current.settings, ...changed }
    saver.save(changed)
  }, [saver])

  if (loaded.status === "loading") return <div className="flex min-h-svh items-center justify-center text-sm text-muted-foreground">Opening the book…</div>
  if (loaded.status === "error") return <div className="flex min-h-svh items-center justify-center p-6"><LoadError what="The book could not be opened" error={loaded.error} retry={loaded.retry} /></div>
  return <Workspace {...loaded.data} changes={changes} bookChanged={bookChanged} keep={keep} flushKept={saver.flush} />
}

/** The window, once the book is open: drawn as it was left (docs/view-state.md), and from then on its own. */
function Workspace({ book, chapters, pages, glossary, settings, changes, bookChanged, keep, flushKept }: {
  book: Book
  chapters: Result<"listChapters">
  pages: Page[]
  glossary: Result<"listGlossary">
  /** As the window was left; read as it is first drawn. */
  settings: Settings
  changes: number
  bookChanged: () => void
  keep: Keep
  /** The page is going: what waits to be kept is sent at once. */
  flushKept: () => void
}) {
  const [stage, setStage] = useState<Stage>(settings.view?.stage ?? "translate")
  const [pickedId, setPickedId] = useState<number | null>(settings.view?.chapterId ?? null)
  // what the middle of the window shows: the chapter, or in its place the glossary or the conversation with Claude
  const [middle, setMiddle] = useState<Middle>(settings.view?.middle ?? "chapter")
  const [sidebarOpen, setSidebarOpen] = useState(settings.sidebarOpen ?? true)
  // the paragraph the translator was at, and in which chapter — chosen in review, at the top in translation: a view of
  // that chapter opens there, and it is kept with the view
  const [at, setAt] = useState(settings.view && settings.view.segmentId !== null ? { chapterId: settings.view.chapterId, segmentId: settings.view.segmentId } : null)
  const onAt = useCallback((chapterId: number, segmentId: number) => setAt((was) => (was?.chapterId === chapterId && was.segmentId === segmentId ? was : { chapterId, segmentId })), [])
  const [scanSize, setScanSize] = useState(settings.scanSize ?? SCAN_SIZE)
  // notes written and not yet saved, wherever they are written in the window
  const [drafts] = useState(() => newDraftStore(settings, keep))
  // the paragraph the chapter is opened at, when it was come to from elsewhere; a new object goes there again
  const [goTo, setGoTo] = useState<{ segmentId: number } | null>(null)
  // the page the review screen opens on, when the chapter was reached by turning the scan past the last one's end
  const [arrivalPage, setArrivalPage] = useState<number | null>(null)
  // where the chapter scrolls; the window itself never does
  const body = useRef<HTMLDivElement>(null)
  useScrollKeys(body)
  // where the translator is, as the chapter tells it: said to Claude with each message (docs/assistant.md §13). Kept
  // aside, not drawn: choosing words does not draw the window again
  const place = useRef<ChapterPlace | null>(null)
  const onPlace = useCallback((now: ChapterPlace | null) => { place.current = now }, [])
  const placeNow = useCallback((): Place | null => place.current && { ...place.current, onScreen: onScreen(body.current) }, [])
  // the conversation with Claude, beside the book
  const [claudeOpen, setClaudeOpen] = useState(settings.claudeOpen ?? false)
  // which conversation, and what is being written to it: kept here, so that the panel closed and opened again has them
  const chat = useChat(settings, keep)
  const toggleClaude = useCallback(() => setClaudeOpen((open) => !open), [])
  // the conversation is never shown twice: in the middle, it is not beside it, and there is nothing else to show there
  const chatInMiddle = middle === "chat"
  // while the panel is closed, what Claude is doing is said on its button: looked at only then, and only once the
  // server has the conversation
  const watching = chat.known && !claudeOpen && !chatInMiddle
  const [closedStatus, setClosedStatus] = useState<Status>(null)
  const onToggleKey = useEffectEvent(() => {
    if (!chatInMiddle) toggleClaude()
  })
  // how wide it was dragged, in pixels: closed and opened again, it is as wide
  const claude = usePanelRef()
  const [claudeWidth, setClaudeWidth] = useState(settings.claudeWidth ?? CLAUDE_WIDTH)
  // ⌘L from anywhere, an editor included
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== "l") return
      event.preventDefault()
      onToggleKey()
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  const chapter = chapters.find((c) => c.id === pickedId) ?? chapters[0]
  const atHere = at && chapter && at.chapterId === chapter.id ? at.segmentId : null
  const translating = middle === "chapter" && stage === "translate"
  // how the window is left is kept as it changes: the server holds it for a reload and for the next launch, which a
  // browser's own storage, kept by address, would not be — the server's port is another at every launch
  // where the book's side of the window is: kept for a reload and the next launch, and a place gone back to
  const view: View | null = chapter ? { stage, chapterId: chapter.id, middle, segmentId: atHere } : null
  useKept(keep, "view", view)
  // where the translator has been in the window, to go back and forward through it (lib/nav-history.ts)
  const [history, setHistory] = useState<History | null>(() => view && historyOf(view))
  useKept(keep, "sidebarOpen", sidebarOpen)
  useKept(keep, "claudeOpen", claudeOpen)
  useKept(keep, "claudeWidth", claudeWidth)
  useKept(keep, "scanSize", scanSize)
  // in translation, the paragraph at the top is where the translator is, once the scroll is still
  const topOfChapter = useEffectEvent(() => {
    const top = translating ? atTop(body.current) : null
    if (chapter && top !== null) onAt(chapter.id, top)
    return top
  })
  useEffect(() => {
    // heard on the way down, from whichever element the chapter is in now: it is drawn anew with each chapter
    let still = 0
    const onScroll = (event: Event) => {
      if (event.target !== body.current) return
      clearTimeout(still)
      still = window.setTimeout(() => topOfChapter(), SCROLL_MS)
    }
    document.addEventListener("scroll", onScroll, true)
    return () => {
      clearTimeout(still)
      document.removeEventListener("scroll", onScroll, true)
    }
  }, [])
  /** Go elsewhere in the book's side of the window: another stage, chapter, or what the middle shows — and, in a
   *  chapter, to a paragraph (goTo) or to where it opens. Another chapter opens on its first page in review. Kept
   *  as a place gone to, with where in this one the translator was as they left it. */
  // where in this place the translator is now: in translation, the paragraph at the top as it is (not as it was when
  // the scroll last stood still); in review, the one chosen
  const hereNow = () => (translating ? atTop(body.current) : null) ?? atHere
  // what chapters show, kept: a chapter gone to is asked for first, and the window changes once it is there
  const [chapterData] = useState(() => cacheOf(loadChapter))
  // and the book's notes tied to no paragraph, which review shows above every chapter's list: under 0, the book's
  const [unlinkedNotes] = useState(() => cacheOf(() => request("listUnlinkedNotes", {})))
  const [, startTransition] = useTransition()
  const arriving = useRef(0)
  // the place being gone to, while what it shows is asked for: where the next going builds from
  const pending = useRef<View | null>(null)
  /** Change the window to show `to`, once what it shows is there: a chapter not yet had (in review, with the notes
   *  above its list) is asked for first, the window as it is meanwhile (React's transition: nothing between the two, no
   *  placeholder), then changed at once; anything else at once. Asked to go elsewhere meanwhile, only the last goes —
   *  and it was made from this one (`pending`), so nothing asked for is lost. */
  const arrive = (to: View, apply: () => void) => {
    const ticket = ++arriving.current
    const wanted = to.middle !== "chapter" ? [] : [chapterData.peek(to.chapterId, changes) === undefined && chapterData.get(to.chapterId, changes), to.stage === "review" && unlinkedNotes.peek(0, changes) === undefined && unlinkedNotes.get(0, changes)].filter((p) => p !== false)
    if (wanted.length === 0) {
      pending.current = null
      return apply()
    }
    pending.current = to
    startTransition(async () => {
      // one that cannot be had is shown as it fails, in its place
      await Promise.allSettled(wanted)
      if (ticket !== arriving.current) return
      pending.current = null
      startTransition(apply)
    })
  }
  const go = (next: { stage?: Stage; chapterId?: number; middle: Middle; goTo?: { segmentId: number } }) => {
    if (!view) {
      // a book with no chapters: only what the middle shows changes
      if (next.stage) setStage(next.stage)
      setMiddle(next.middle)
      return
    }
    const here = hereNow()
    // from the place still being gone to, if there is one: what was asked for before stays asked for
    const from = pending.current ?? view
    const chapterId = next.chapterId ?? from.chapterId
    const to: View = { stage: next.stage ?? from.stage, chapterId, middle: next.middle, segmentId: next.goTo?.segmentId ?? (chapterId === view.chapterId ? here : null) }
    arrive(to, () => {
      setHistory((was) => was && visit(leave(was, here), to))
      setStage(to.stage)
      if (chapterId !== view.chapterId || next.chapterId !== undefined) {
        setPickedId(chapterId)
        setArrivalPage(null)
      }
      setMiddle(to.middle)
      if (to.middle === "chapter") setGoTo(next.goTo ?? null)
    })
  }
  /** Back to the place before, or forward to the one after, as a browser goes: where in it the translator was when
   *  they left it is where it opens (the chapter opens at `at`). */
  const travel = (by: -1 | 1) => {
    if (!history) return
    const moved = step(leave(history, hereNow()), by)
    if (!moved) return
    const { view: to } = moved
    arrive(to, () => {
      setHistory(moved.history)
      setStage(to.stage)
      setPickedId(to.chapterId)
      setArrivalPage(null)
      setMiddle(to.middle)
      setGoTo(null)
      if (to.segmentId !== null) setAt({ chapterId: to.chapterId, segmentId: to.segmentId })
    })
  }
  // ⌘[ and ⌘], as a browser and Finder have them: by where the keys are, whatever the layout, and while Korean is
  // being typed; from anywhere, an editor included, as ⌘L
  const onTravelKey = useEffectEvent((by: -1 | 1) => travel(by))
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey) return
      const by = event.code === "BracketLeft" ? -1 : event.code === "BracketRight" ? 1 : 0
      if (!by) return
      event.preventDefault()
      onTravelKey(by)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])
  // the settings: ⌘, as a Mac app has it, from anywhere, an editor included; by where the key is, as ⌘[
  const [settingsOpen, setSettingsOpen] = useState(false)
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.code !== "Comma") return
      event.preventDefault()
      setSettingsOpen(true)
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [])

  // the page is going (a reload, the window closed): where the chapter is scrolled to, and what is being written to
  // Claude, are kept now, not once they are still; and what waits to be kept is sent
  const onLeave = useEffectEvent(() => {
    const top = topOfChapter()
    if (chapter && top !== null) keep({ view: { stage, chapterId: chapter.id, middle, segmentId: top } })
    keep({ claudeDraft: keptDraft(chat.convId, chat.draft) })
    drafts.keepNow()
    flushKept()
  })
  useEffect(() => {
    const leave = () => onLeave()
    window.addEventListener("pagehide", leave)
    return () => window.removeEventListener("pagehide", leave)
  }, [])

  return (
    <DraftsContext value={drafts}>
      <SidebarProvider className="h-svh" open={sidebarOpen} onOpenChange={setSidebarOpen}>
        <title>{book.title}</title>
        {watching && <WatchConversation convId={chat.convId} onStatus={setClosedStatus} />}
        <WindowControls back={{ can: !!history && canBack(history), go: () => travel(-1) }} forward={{ can: !!history && canForward(history), go: () => travel(1) }} />
        <Boundary name="sidebar" what="The sidebar could not be shown">
          <AppSidebar
            book={book}
            stage={stage}
            onStage={(next) => go({ stage: next, middle: "chapter" })}
            chapters={chapters}
            selectedId={chapter?.id ?? null}
            onPick={(id) => go({ chapterId: id, middle: "chapter" })}
            middle={middle}
            glossary={{ undecided: glossary.filter((t) => !t.translation).length, onOpen: () => go({ middle: "glossary" }) }}
            onChat={() => go({ middle: "chat" })}
            onSettings={() => setSettingsOpen(true)}
          />
        </Boundary>
        <SettingsDialog open={settingsOpen} onOpenChange={setSettingsOpen} />
        {/* the window stays still: the chapter scrolls under the header, and in review the scan and the list each on their own */}
        {/* inset by the frame's own gap, corner and lift (index.css), named by shadcn's own variants to outweigh them */}
        <SidebarInset className="min-w-0 overflow-hidden md:peer-data-[variant=inset]:m-(--frame-gap) md:peer-data-[variant=inset]:ml-0 md:peer-data-[variant=inset]:rounded-(--frame-radius) md:peer-data-[variant=inset]:pt-(--frame-lift) md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ml-(--frame-gap)">
          <ResizablePanelGroup
            orientation="horizontal"
            onLayoutChanged={(_, { isUserInteraction }) => {
              if (!isUserInteraction || !claude.current) return
              setClaudeWidth(Math.round(claude.current.getSize().inPixels))
            }}
          >
            <ResizablePanel id="book" minSize="40%" className="flex flex-col">
              {middle === "chat" ? (
                <Boundary name="chat" what="The conversation could not be shown">
                  {/* in the book's place, under the window's own header: one row, as sidebar-08 has it; what is said keeps
                      to the book's line */}
                  <ChatView
                    chat={chat}
                    changes={changes}
                    place={placeNow}
                    column="max-w-(--measure)"
                    head={({ title, status, actions }) => (
                      <WindowHeader
                        book={book.title}
                        crumb={
                          <BreadcrumbItem className="min-w-0 gap-2">
                            <ConversationStatus status={status} />
                            <BreadcrumbPage className="flex min-w-0"><ConversationTitle title={title} /></BreadcrumbPage>
                          </BreadcrumbItem>
                        }
                        actions={actions}
                        side={{ open: false, disabled: true, onToggle: toggleClaude, status: null }}
                      />
                    )}
                  />
                </Boundary>
              ) : (
                <>
                  <WindowHeader
                    book={book.title}
                    crumb={
                      (middle === "glossary" || chapter) && (
                        <BreadcrumbItem className="min-w-0">
                          <BreadcrumbPage className="block truncate" title={middle === "glossary" ? "Glossary" : chapter!.title}>{middle === "glossary" ? "Glossary" : chapter!.title}</BreadcrumbPage>
                        </BreadcrumbItem>
                      )
                    }
                    side={{ open: claudeOpen, disabled: false, onToggle: toggleClaude, status: watching ? closedStatus : null }}
                  />
                  {/* another place in the book is drawn afresh, past whatever broke where the reader was */}
                  <Boundary key={middle === "glossary" ? "glossary" : `${stage}:${chapter?.id}`} name="body" what="This part of the book could not be shown">
                    {middle === "glossary" ? (
                      <div key="glossary" ref={body} data-body tabIndex={-1} className="no-scrollbar min-h-0 flex-1 overflow-y-auto outline-none">
                        <GlossaryView
                          terms={glossary}
                          onChanged={bookChanged}
                          onGo={({ segmentId, chapterId }) => {
                            go({ middle: "chapter", stage: "translate", chapterId, goTo: { segmentId } })
                          }}
                        />
                      </div>
                    ) : chapter && stage === "review" ? (
                      <ReviewView
                        key={chapter.id}
                        chapter={chapter}
                        data={chapterData}
                        unlinkedNotes={unlinkedNotes}
                        chapters={chapters}
                        pages={pages}
                        arrivalPage={arrivalPage}
                        openAt={atHere}
                        scanSize={scanSize}
                        changes={changes}
                        onChanged={bookChanged}
                        onAt={onAt}
                        onScanSize={setScanSize}
                        onChapter={(id, pageNo) => {
                          // reading on into the next chapter: where the translator is moves on, no place is added —
                          // unless they have asked to go elsewhere, which goes
                          if (pending.current) return
                          arrive({ stage, chapterId: id, middle, segmentId: null }, () => {
                            setHistory((was) => was && replace(was, { stage, chapterId: id, middle, segmentId: null }))
                            setPickedId(id)
                            setArrivalPage(pageNo)
                          })
                        }}
                      />
                    ) : chapter ? (
                      // a place of its own for each chapter: one gone to opens at its top (or where it is opened at),
                      // as it is shown, and the chapter left keeps where it was read until then
                      <div key={chapter.id} ref={body} data-body tabIndex={-1} className="no-scrollbar min-h-0 flex-1 overflow-y-auto outline-none">
                        <ChapterView chapter={chapter} data={chapterData} glossary={glossary} changes={changes} goTo={goTo} openAt={atHere} onChanged={bookChanged} onPlace={onPlace} />
                      </div>
                    ) : (
                      <p className="p-4 text-sm text-muted-foreground">This book has no chapters.</p>
                    )}
                  </Boundary>
                </>
              )}
            </ResizablePanel>
            {claudeOpen && !chatInMiddle && (
              <>
                {/* its top is where the window is moved by: there too it is dragged, not the window */}
                <ResizableHandle className="app-no-drag" />
                <ResizablePanel id="claude" panelRef={claude} defaultSize={`${claudeWidth}px`} minSize="320px" maxSize="50%" groupResizeBehavior="preserve-pixel-size">
                  <Boundary name="claude" what="Claude's panel could not be shown">
                    {/* beside the book, a part of the window that goes with what it shows */}
                    <aside className="h-full">
                      <ChatView
                        chat={chat}
                        changes={changes}
                        place={placeNow}
                        actions={
                          <Button variant="ghost" size="icon-sm" className="app-no-drag text-muted-foreground" aria-label="Open as a page" title="Open as a page" onClick={() => go({ middle: "chat" })}>
                            <HugeiconsIcon icon={ArrowExpand01Icon} strokeWidth={2} />
                          </Button>
                        }
                      />
                    </aside>
                  </Boundary>
                </ResizablePanel>
              </>
            )}
          </ResizablePanelGroup>
        </SidebarInset>
      </SidebarProvider>
    </DraftsContext>
  )
}

/** What stands beside the window's buttons, where the window's title would be: the sidebar's trigger — there whether
 *  the sidebar is open or away, which a trigger in the sidebar or in the middle's header would not be. Where the
 *  buttons end (--window-controls-x, index.css), 8 px down as the inset sidebar and the middle are, as tall as the
 *  header: level with them. */
function WindowControls({ back, forward }: { back: { can: boolean; go: () => void }; forward: { can: boolean; go: () => void } }) {
  const { open, isMobile } = useSidebar()
  // back and forward at the end of the sidebar's top row while it is beside the middle — their icons as far in from
  // the end of its items' ground (--sidebar-width less its padding) as its content is from their start, 12 px; with it away (or
  // a sheet, in a narrow window), after the trigger: the three buttons, 2 px apart. They go with the sidebar, as fast.
  const beside = open && !isMobile
  return (
    <div className={cn("fixed top-(--controls-top) left-(--window-controls-x) z-20 flex h-(--header-height) items-center gap-0.5 transition-[width] duration-200 ease-linear", beside ? "w-[calc(var(--sidebar-width)-var(--window-controls-x)-var(--sidebar-pad))]" : "w-25")}>
      {/* quiet as the breadcrumb is, open or not (as a window's toggles are: the sidebar shows that it is open); its
          own colour on hover. Whether it is open is said to assistive technology */}
      <SidebarTrigger className="app-no-drag text-muted-foreground" aria-pressed={open} />
      <div className="ml-auto flex items-center gap-0.5">
        <Button variant="ghost" size="icon-sm" className="app-no-drag text-muted-foreground" aria-label="Back" title="Back (⌘[)" disabled={!back.can} onClick={back.go}>
          <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={2} />
        </Button>
        <Button variant="ghost" size="icon-sm" className="app-no-drag text-muted-foreground" aria-label="Forward" title="Forward (⌘])" disabled={!forward.can} onClick={forward.go}>
          <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={2} />
        </Button>
      </div>
    </div>
  )
}

/** The window's header, over what is in its middle: the sidebar's trigger and where in the book that is — one line,
 *  whatever the width: the titles are cut short and said in full on hover, and the book's title shows only where the
 *  header itself has room (its width is the middle's, not the window's) — then what is done with what is shown, and
 *  the panel beside it, the left trigger's mirror image. */
function WindowHeader({ book, crumb, actions, side }: {
  book: string
  /** Where in the book, after its title: a breadcrumb's item. */
  crumb: ReactNode
  actions?: ReactNode
  side: { open: boolean; disabled: boolean; onToggle: () => void; status: Status }
}) {
  return (
    // with the sidebar away, what begins it clears the window's buttons and the sidebar's trigger (WindowControls): the
    // trigger's x, it and back and forward (100 px) and a gap of 8, less the header's own 16 px and how far in the
    // middle stands (--frame-gap; none when the sidebar is a sheet): 92 px past its x, less that
    <header className="@container flex h-(--header-height) shrink-0 items-center gap-2 transition-[padding] duration-200 ease-linear max-md:pl-[calc(var(--window-controls-x)+--spacing(23))] group-has-data-[collapsible=offcanvas]/sidebar-wrapper:pl-[calc(var(--window-controls-x)+--spacing(23)-var(--frame-gap))]">
      <div className="flex min-w-0 items-center gap-2 px-4">
        <Breadcrumb className="min-w-0">
          <BreadcrumbList className="flex-nowrap">
            <BreadcrumbItem className="hidden min-w-0 shrink-[2] truncate @xl:block" title={book}>{book}</BreadcrumbItem>
            {crumb && (
              <>
                <BreadcrumbSeparator className="hidden shrink-0 @xl:block" />
                {crumb}
              </>
            )}
          </BreadcrumbList>
        </Breadcrumb>
      </div>
      <div className="mr-(--header-end) ml-auto flex shrink-0 items-center gap-1">
        {actions}
        <PanelButton status={side.status} open={side.open} disabled={side.disabled} onToggle={side.onToggle} />
      </div>
    </header>
  )
}

export default App
