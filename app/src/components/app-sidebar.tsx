import { Book02Icon, BubbleChatIcon, DocumentValidationIcon, Settings01Icon, TextFontIcon, TranslateIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { cn } from "cn"

import type { Book, Chapter } from "@shared/protocol.ts"

import { Badge } from "@/components/ui/badge"
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"

/** What is not chosen is quieter than what is, as shadcn's sidebar has its groups' labels: the sidebar's colour at
 *  70%. Hovered or chosen, shadcn's menu button gives it its full colour again. Its icon follows its text. */
const QUIET = "text-sidebar-foreground/70"
/** An item's own padding, in place of the luma item's 12 (index.css: --item-pad): its content on the window's buttons'
 *  line, its ground no wider than the controls over it. */
const ITEM = "px-(--item-pad)"
/** A count beside a menu item: what only counts, quieter than what it counts, its digits in columns; level with its
 *  title (shadcn places it for an h-8 button, this theme's is h-9; named by shadcn's own variant, which a bare top-2
 *  would not outweigh). */
const COUNT = "font-normal text-muted-foreground tabular-nums peer-data-[size=default]/menu-button:top-2"

/** The two stages of the work on a book: checking the source against the scan, then translating it. */
export type Stage = "review" | "translate"
const STAGES: { stage: Stage; label: string; icon: typeof TranslateIcon }[] = [
  { stage: "review", label: "Review", icon: DocumentValidationIcon },
  { stage: "translate", label: "Translate", icon: TranslateIcon },
]
/** What the middle of the window shows: a chapter, at the stage chosen; the glossary; or the conversation with Claude. */
export type Middle = "chapter" | "glossary" | "chat"

/** The book, its stages, and its chapters. Each chapter counts what is done in the stage: paragraphs checked against
 *  the scan in Review, translated in Translate. */
export function AppSidebar({
  book,
  stage,
  onStage,
  chapters,
  selectedId,
  onPick,
  middle,
  glossary,
  onChat,
  onSettings,
  ...props
}: React.ComponentProps<typeof Sidebar> & {
  book: Book
  stage: Stage
  onStage: (stage: Stage) => void
  chapters: Chapter[]
  selectedId: number | null
  onPick: (chapterId: number) => void
  middle: Middle
  /** The glossary: how many of its terms have no form decided, and opening it. */
  glossary: { undecided: number; onOpen: () => void }
  /** Open the conversation with Claude in the middle of the window. */
  onChat: () => void
  /** Open the settings. */
  onSettings: () => void
}) {
  return (
    // shadcn's own 8 (index.css: --sidebar-pad)
    <Sidebar variant="inset" className="p-(--sidebar-pad)" {...props}>
      {/* the window's buttons stand here. What is under them starts where they do (electron/main.ts, x 20): the inset
          sidebar's own 8 px, then the 12 px shadcn's labels and buttons keep inside — so the header and the groups
          keep none of their own at the sides */}
      {/* ending where the middle's header does (its gap, lift and height), from the sidebar's own padding down */}
      <div className="h-[calc(var(--frame-gap)+var(--frame-lift)+var(--header-height)-var(--sidebar-pad))] shrink-0" />
      {/* as much room under the book as over it (from the window's buttons): the header keeps none below, the book
          6 px, the group its own 8 and the first item's icon its 10 */}
      <SidebarHeader className="px-0 pt-0 pb-0">
        <div className="flex items-center gap-2 px-(--item-pad) pt-2 pb-1.5">
          <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
            <HugeiconsIcon icon={Book02Icon} strokeWidth={2} className="size-4" />
          </div>
          <div className="grid flex-1 text-left text-sm leading-tight">
            <span className="truncate font-medium">{book.title}</span>
            {book.author && <span className="truncate text-xs text-sidebar-foreground/70">{book.author}</span>}
          </div>
        </div>
      </SidebarHeader>
      <SidebarContent>
        {/* the stages, the glossary and the conversation: one group, no label, over the chapters */}
        <SidebarGroup className="px-0">
          <SidebarMenu>
            {STAGES.map((s) => (
              <SidebarMenuItem key={s.stage} data-stage={s.stage}>
                <SidebarMenuButton className={cn(QUIET, ITEM)} isActive={middle === "chapter" && s.stage === stage} aria-current={middle === "chapter" && s.stage === stage ? "true" : undefined} onClick={() => onStage(s.stage)}>
                  <HugeiconsIcon icon={s.icon} strokeWidth={2} />
                  <span>{s.label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            ))}
            <SidebarMenuItem>
              <SidebarMenuButton className={cn(QUIET, ITEM)} isActive={middle === "glossary"} aria-current={middle === "glossary" ? "true" : undefined} onClick={glossary.onOpen}>
                <HugeiconsIcon icon={TextFontIcon} strokeWidth={2} />
                <span>Glossary</span>
              </SidebarMenuButton>
              {glossary.undecided > 0 && <SidebarMenuBadge data-glossary-undecided title="Terms with no form decided" className={COUNT}>{glossary.undecided}</SidebarMenuBadge>}
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton className={cn(QUIET, ITEM)} isActive={middle === "chat"} aria-current={middle === "chat" ? "true" : undefined} onClick={onChat}>
                <HugeiconsIcon icon={BubbleChatIcon} strokeWidth={2} />
                <span>Chat</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        <SidebarGroup className="px-0">
          <SidebarGroupLabel className={ITEM}>Chapters</SidebarGroupLabel>
          <SidebarMenu>
            {chapters.map((chapter) => (
              <SidebarMenuItem key={chapter.id} data-chapter-id={chapter.id}>
                <SidebarMenuButton
                  isActive={middle === "chapter" && chapter.id === selectedId}
                  aria-current={middle === "chapter" && chapter.id === selectedId ? "true" : undefined}
                  className={cn(QUIET, ITEM, chapter.sourceChangedCount > 0 && stage === "translate" ? "pr-20" : "pr-14")}
                  onClick={() => onPick(chapter.id)}
                >
                  <span>{chapter.title}</span>
                </SidebarMenuButton>
                <SidebarMenuBadge className={COUNT}>
                  {/* translations to look at again: their source changed when the book moved to another edition */}
                  {stage === "translate" && chapter.sourceChangedCount > 0 && (
                    <Badge data-source-changed-count title="Translations whose source changed" variant="outline" className="mr-1.5 h-4 px-1.5">{chapter.sourceChangedCount}</Badge>
                  )}
                  {stage === "review" ? chapter.verifiedCount : chapter.translatedCount}/{chapter.segmentCount}
                </SidebarMenuBadge>
              </SidebarMenuItem>
            ))}
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>
      <SidebarFooter className="px-0">
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton className={cn(QUIET, ITEM)} title="Settings ⌘," onClick={onSettings}>
              <HugeiconsIcon icon={Settings01Icon} strokeWidth={2} />
              <span>Settings</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
    </Sidebar>
  )
}
