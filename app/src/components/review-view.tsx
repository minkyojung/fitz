import { Fragment, useEffect, useState } from "react"
import { Add01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { usePanelRef } from "react-resizable-panels"
import { toast } from "sonner"

import type { Chapter, Note, Page, Segment, SegmentPatch } from "@shared/protocol.ts"

import type { ChapterData } from "@/components/chapter-view"
import { LoadError } from "@/components/load-error"
import { PageViewer } from "@/components/page-viewer"
import { ReviewRow } from "@/components/review-row"
import { Button } from "@/components/ui/button"
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable"
import { Skeleton } from "@/components/ui/skeleton"
import { UnlinkedNotes } from "@/components/unlinked-notes"
import { request } from "@/data/api"
import { useKeymap } from "@/hooks/use-keymap"
import { useLoad } from "@/hooks/use-load"
import { useSegmentEdits } from "@/hooks/use-segment-edits"
import type { Cache } from "@/lib/chapter-cache"
import { chapterForPage } from "@/lib/pages"

const on = (segment: Segment, pageNo: number) => segment.pageStart <= pageNo && pageNo <= segment.pageEnd

/** A chapter's source beside the scan, the two always on the same page: choosing a paragraph turns the scan to it,
 *  turning the scan chooses the page's first paragraph — in another chapter, if the page is past this one's end. */
export function ReviewView({ chapter, data, unlinkedNotes, chapters, pages, arrivalPage, openAt, scanSize, changes, onChanged, onChapter, onAt, onScanSize }: {
  chapter: Chapter
  /** What chapters show, kept (lib/chapter-cache.ts), as in translation: this one begins with it when it was asked for
   *  before it was gone to. */
  data: Cache<ChapterData>
  /** The book's author's notes tied to no paragraph, kept the same way (under 0: they are the book's, not a chapter's). */
  unlinkedNotes: Cache<Note[]>
  chapters: Chapter[]
  pages: Page[]
  /** The page to open on, when the chapter was reached by turning the scan. */
  arrivalPage: number | null
  /** The paragraph to open at, chosen: the one the translator was at in this chapter. */
  openAt: number | null
  /** How much of the width the scan takes, in percent, as it opens; 0: folded away. */
  scanSize: number
  /** Counts the book's changes: a new number loads the paragraphs again. */
  changes: number
  /** Called once this view has changed what the server holds. */
  onChanged: () => void
  /** Turning the scan reached a page of another chapter. */
  onChapter: (chapterId: number, pageNo: number) => void
  /** Told the paragraph chosen, once the chapter is shown. */
  onAt: (chapterId: number, segmentId: number) => void
  /** Told how much of the width the scan takes, as it is dragged or folded. */
  onScanSize: (percent: number) => void
}) {
  const loaded = useLoad(chapter.id, () => data.get(chapter.id, changes), changes, data.peek(chapter.id, changes))
  // the book's author's notes tied to no paragraph, whatever chapter is shown: any can be tied here
  const unlinked = useLoad("unlinked", () => unlinkedNotes.get(0, changes), changes, unlinkedNotes.peek(0, changes))
  // undefined: nothing chosen yet, so the arrival page's first paragraph, or the chapter's first
  const [chosen, setChosen] = useState<number | null | undefined>(openAt ?? undefined)
  const [shownPage, setShownPage] = useState<number | null>(arrivalPage)
  const scan = usePanelRef()
  // read as it opens: a size given later would lay the panels out again
  const [scanOpens] = useState(scanSize)

  const segments = loaded.status === "ready" ? loaded.data.segments : []
  // the paragraph it opened at is gone (merged away, or the book moved to another edition): as if none was chosen
  if (loaded.status === "ready" && openAt !== null && chosen === openAt && !segments.some((s) => s.id === openAt)) setChosen(undefined)
  const selectedId = chosen === undefined ? (segments.find((s) => shownPage === null || on(s, shownPage))?.id ?? null) : chosen
  const selected = segments.find((s) => s.id === selectedId) ?? null
  const pageNo = shownPage ?? selected?.pageStart ?? chapter.startPage ?? pages[0]?.pageNo ?? 0
  const shown = loaded.status === "ready"
  useEffect(() => {
    if (shown && selectedId !== null) onAt(chapter.id, selectedId)
  }, [shown, chapter.id, selectedId, onAt])

  const select = (segment: Segment) => {
    setChosen(segment.id)
    setShownPage(segment.pageStart)
  }
  // the source is edited where it is shown; an edit chooses its paragraph, so the scan follows Tab
  const edits = useSegmentEdits({ side: "source", segments, setSegments: (s) => loaded.status === "ready" && loaded.set({ ...loaded.data, segments: s }), onChanged, onEditing: select })
  /** A caption on a page the import left it out of: put after the page's last paragraph (or the one before the page),
   *  and opened with its placeholder chosen, to be typed over. */
  async function addCaption(pageNo: number) {
    const before = segments.filter((s) => s.pageStart <= pageNo).at(-1)
    try {
      const caption = await request("insertSegment", { chapterId: chapter.id, afterIdx: before?.idx ?? -1, kind: "caption", text: "Caption", pageNo })
      if (loaded.status === "ready") loaded.set({ ...loaded.data, segments: segments.toSpliced(before ? segments.indexOf(before) + 1 : 0, 0, caption) })
      select(caption)
      edits.edit(caption, "all")
    } catch (e) {
      toast.error("The caption was not added", { description: e instanceof Error ? e.message : String(e) })
    } finally {
      onChanged()
    }
  }
  async function merge(segment: Segment) {
    try {
      await request("mergeWithNext", { id: segment.id, expectVersion: segment.version })
    } catch (e) {
      toast.error("The paragraphs were not merged", { description: e instanceof Error ? e.message : String(e) })
    } finally {
      onChanged()
    }
  }
  /** Verify a paragraph or change its kind: one save, named with the version on screen. */
  async function change(segment: Segment, patch: SegmentPatch) {
    try {
      const saved = await request("updateSegment", { id: segment.id, patch, expectVersion: segment.version })
      if (loaded.status === "ready") loaded.set({ ...loaded.data, segments: segments.map((s) => (s.id === saved.id ? saved : s)) })
    } catch (e) {
      toast.error("The paragraph was not changed", { description: e instanceof Error ? e.message : String(e) })
    } finally {
      onChanged()
    }
  }
  const turnTo = (n: number) => {
    const first = segments.find((s) => on(s, n))
    if (first) {
      setChosen(first.id)
      setShownPage(n)
      return
    }
    const owner = chapterForPage(chapters, n)
    if (owner && owner.id !== chapter.id) return onChapter(owner.id, n)
    setChosen(null)
    setShownPage(n)
  }
  const step = (by: 1 | -1) => {
    const at = segments.findIndex((s) => s.id === selectedId)
    const next = segments[at === -1 ? 0 : Math.min(segments.length - 1, Math.max(0, at + by))]
    if (next) select(next)
  }
  useKeymap({
    ArrowDown: () => step(1),
    j: () => step(1),
    ArrowUp: () => step(-1),
    k: () => step(-1),
    " ": () => selected && void change(selected, { verified: !selected.verified }),
    Enter: () => selected && edits.edit(selected, "end"),
    "Mod+i": () => (scan.current?.isCollapsed() ? scan.current.expand() : scan.current?.collapse()),
  })

  return (
    <ResizablePanelGroup
      orientation="horizontal"
      className="min-h-0 flex-1 border-t"
      onLayoutChanged={(layout, { requestedLayout }) => {
        // the size asked for, not the one a narrow window holds it to for now
        const size = requestedLayout?.scan ?? layout.scan
        if (size !== undefined) onScanSize(Math.round(size * 10) / 10)
      }}
    >
      <ResizablePanel id="scan" panelRef={scan} defaultSize={`${scanOpens}%`} minSize="20%" collapsible collapsedSize={0}>
        <PageViewer pages={pages} pageNo={pageNo} boxes={selected?.boxes ?? []} onPage={turnTo} />
      </ResizablePanel>
      <ResizableHandle withHandle />
      <ResizablePanel id="list" defaultSize={`${100 - scanOpens}%`} minSize="30%">
        {/* the page's notice stays above the list, where the list's page headers cannot cover it */}
        <div className="flex h-full flex-col">
          {unlinked.status === "ready" && <UnlinkedNotes notes={unlinked.data} chosen={selected} onChanged={onChanged} />}
          {loaded.status === "ready" && !segments.some((s) => on(s, pageNo)) && (
            <div data-empty-page role="status" className="flex shrink-0 items-center gap-3 border-b px-3 py-2 text-sm text-muted-foreground">
              <span>p. {pageNo} · No paragraphs on this page.</span>
              {/* only a page of this chapter: the pages before the first chapter belong to none */}
              {chapterForPage(chapters, pageNo)?.id === chapter.id && (
                <Button variant="outline" size="xs" onClick={() => void addCaption(pageNo)}>
                  <HugeiconsIcon icon={Add01Icon} strokeWidth={2} />
                  Add caption
                </Button>
              )}
            </div>
          )}
          <div data-review-list className="no-scrollbar min-h-0 flex-1 overflow-auto px-3 pb-8">
            {loaded.status === "loading" && (
              <div className="flex flex-col gap-3 pt-3" aria-busy="true">
                {[0, 1, 2].map((i) => <Skeleton key={i} className="h-16" />)}
              </div>
            )}
            {loaded.status === "error" && (
              <div className="pt-3">
                <LoadError what={`${chapter.title} could not be loaded`} error={loaded.error} retry={loaded.retry} />
              </div>
            )}
            {segments.map((segment, i) => (
              <Fragment key={segment.id}>
                {segment.pageStart !== segments[i - 1]?.pageStart && (
                  <h3 className="sticky top-0 z-10 bg-background pt-3 pb-1 text-xs font-medium text-muted-foreground">p. {segment.pageStart}</h3>
                )}
                <ReviewRow
                  segment={segment}
                  selected={segment.id === selectedId}
                  source={edits.sideOf(segment)}
                  hasNext={i < segments.length - 1}
                  onSelect={() => select(segment)}
                  onVerify={(verified) => void change(segment, { verified })}
                  onKind={(kind) => void change(segment, { kind })}
                  onMerge={() => void merge(segment)}
                />
              </Fragment>
            ))}
          </div>
        </div>
      </ResizablePanel>
    </ResizablePanelGroup>
  )
}
