import { ArrowLeft01Icon, ArrowRight01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import type { CSSProperties, ReactNode } from "react"

import { AppSidebar } from "@/components/app-sidebar"
import { PanelButton } from "@/components/panel-button"
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { SidebarInset, SidebarProvider, SidebarTrigger } from "@/components/ui/sidebar"

import { book, chapters } from "./demo-book"

const none = () => {}

/** The app's window as it opens on the demo book (App.tsx): the sidebar with its chapters, and the middle — inset in the
 *  window, its header saying where in the book this is, `children` under it (the chapter, scrolled as the scene has
 *  it) and Claude's panel beside it when there is one. Drawn with the app's own components; where App.tsx draws a part
 *  itself and keeps it to itself (its header, the controls beside the window's buttons), with the same components and
 *  classes. What Electron gives the page and a browser does not — the window's buttons, and where they end
 *  (env(titlebar-area-x), index.css) — is drawn here as Electron has it. */
export function AppWindow({ width, height, chapterId = 1, panel, children }: {
  width: number
  height: number
  /** The chapter open. */
  chapterId?: number
  /** Claude's panel beside the book: as wide as it was dragged to, and what it holds. */
  panel?: { width: number; content: ReactNode }
  children: ReactNode
}) {
  const chapter = chapters.find((c) => c.id === chapterId)!
  return (
    <div
      className="relative overflow-clip rounded-(--window-radius) shadow-[0_0_0_0.5px_rgb(0_0_0/0.18),0_10px_24px_rgb(0_0_0/0.08),0_30px_80px_rgb(0_0_0/0.16)] dark:shadow-[0_0_0_0.5px_rgb(255_255_255/0.18),0_30px_80px_rgb(0_0_0/0.6)]"
      // where Electron's title area begins, after the window's buttons (measured 2026-12-06: the sidebar's trigger at 80)
      style={{ width, height, "--window-controls-x": "80px" } as CSSProperties}
    >
      <SidebarProvider className="h-full min-h-0">
        {/* the sidebar as it stands open beside the middle: shadcn's inset sidebar, drawn in place (its open one is fixed
            to the browser's window, not to this one), so that what goes with it — the middle's inset — goes as it does */}
        <div className="group peer h-full text-sidebar-foreground" data-state="expanded" data-collapsible="" data-variant="inset" data-side="left" data-slot="sidebar">
          <AppSidebar collapsible="none" book={book} stage="translate" onStage={none} chapters={chapters} selectedId={chapterId} onPick={none} middle="chapter" glossary={{ undecided: 0, onOpen: none }} onChat={none} onSettings={none} />
        </div>
        {/* App.tsx's own classes for the middle */}
        <SidebarInset className="min-w-0 overflow-hidden md:peer-data-[variant=inset]:m-(--frame-gap) md:peer-data-[variant=inset]:ml-0 md:peer-data-[variant=inset]:rounded-(--frame-radius) md:peer-data-[variant=inset]:pt-(--frame-lift) md:peer-data-[variant=inset]:peer-data-[state=collapsed]:ml-(--frame-gap)">
          <div className="flex h-full min-h-0">
            <div className="flex min-w-0 flex-1 flex-col">
              <WindowHeader title={book.title} crumb={chapter.title} panelOpen={!!panel} />
              <div data-body className="min-h-0 flex-1 overflow-clip">{children}</div>
            </div>
            {panel && (
              <>
                {/* the resizable handle between them, as it is drawn (ui/resizable.tsx) */}
                <div data-slot="resizable-handle" className="relative flex w-px shrink-0 bg-border" />
                <aside className="h-full shrink-0" style={{ width: panel.width }}>
                  {panel.content}
                </aside>
              </>
            )}
          </div>
        </SidebarInset>
        <WindowControls />
      </SidebarProvider>
      <WindowButtons />
    </div>
  )
}

/** App.tsx's WindowHeader: the book and the chapter, then the button for Claude's panel. */
function WindowHeader({ title, crumb, panelOpen }: { title: string; crumb: string; panelOpen: boolean }) {
  return (
    <header className="@container flex h-(--header-height) shrink-0 items-center gap-2">
      <div className="flex min-w-0 items-center gap-2 px-4">
        <Breadcrumb className="min-w-0">
          <BreadcrumbList className="flex-nowrap">
            <BreadcrumbItem className="hidden min-w-0 shrink-[2] truncate @xl:block">{title}</BreadcrumbItem>
            <BreadcrumbSeparator className="hidden shrink-0 @xl:block" />
            <BreadcrumbItem className="min-w-0">
              <BreadcrumbPage className="block truncate">{crumb}</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
      </div>
      <div className="mr-(--header-end) ml-auto flex shrink-0 items-center gap-1">
        <PanelButton status={null} open={panelOpen} disabled={false} onToggle={none} />
      </div>
    </header>
  )
}

/** App.tsx's WindowControls, with the sidebar open: its trigger beside the window's buttons, back and forward at its top
 *  row's end — in the window, where the app has them fixed to it. */
function WindowControls() {
  return (
    <div className="absolute top-(--controls-top) left-(--window-controls-x) z-20 flex h-(--header-height) w-[calc(var(--sidebar-width)-var(--window-controls-x)-var(--sidebar-pad))] items-center gap-0.5">
      <SidebarTrigger className="text-muted-foreground" aria-pressed />
      <div className="ml-auto flex items-center gap-0.5">
        <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label="Back">
          <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={2} />
        </Button>
        <Button variant="ghost" size="icon-sm" className="text-muted-foreground" aria-label="Forward" disabled>
          <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={2} />
        </Button>
      </div>
    </div>
  )
}

/** The window's three buttons, where Electron puts them (electron/main.ts: 16 in, 21 down; 14 px, 9 apart), in the grey
 *  macOS gives a window not in front: the video's colours are the notes' blue and the memos' yellow only. */
function WindowButtons() {
  return (
    <div aria-hidden className="absolute top-[21px] left-[16px] z-20 flex gap-[9px]">
      {[0, 1, 2].map((i) => (
        <span key={i} className="size-[14px] rounded-full bg-foreground/12 ring-[0.5px] ring-foreground/10" />
      ))}
    </div>
  )
}
