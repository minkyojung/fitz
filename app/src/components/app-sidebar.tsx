import { Book02Icon, BubbleChatIcon, DocumentValidationIcon, TextFontIcon, TranslateIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { cn } from "cn"

import type { Book, Chapter } from "@shared/protocol.ts"

import { Badge } from "@/components/ui/badge"
import {
  Sidebar,
  SidebarContent,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
} from "@/components/ui/sidebar"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"

/** What is not chosen is quieter than what is, as shadcn's sidebar has its groups' labels: the sidebar's colour at
 *  70%. Hovered or chosen, shadcn's menu button gives it its full colour again. Its icon follows its text. */
const QUIET = "text-sidebar-foreground/70"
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
}) {
  return (
    <Sidebar variant="inset" {...props}>
      {/* the window's buttons stand here. What is under them starts where they do (electron/main.ts, x 20): the inset
          sidebar's own 8 px, then the 12 px shadcn's labels and buttons keep inside — so the header and the groups
          keep none of their own at the sides */}
      <div className="h-(--header-height) shrink-0" />
      <SidebarHeader className="px-0 pt-0">
        <div className="flex items-center gap-2 px-3 py-2">
          <div className="flex aspect-square size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
            <HugeiconsIcon icon={Book02Icon} strokeWidth={2} className="size-4" />
          </div>
          <div className="grid flex-1 text-left text-sm leading-tight">
            <span className="truncate font-medium">{book.title}</span>
            {book.author && <span className="truncate text-xs text-sidebar-foreground/70">{book.author}</span>}
          </div>
        </div>
      </SidebarHeader>
      {/* the stage: not a place but how the whole window works, so a switch under the book (as shadcn's sidebars keep
          a version or team switcher in the head), right over the chapters whose counts it decides. Always says which
          stage it is; the one it is, pressed from the glossary or the conversation, is back to the chapter */}
      <div className="px-2 pb-1">
        <ToggleGroup aria-label="Stage" variant="outline" size="sm" spacing={0} className="w-full" value={[stage]} onValueChange={(values) => onStage((values[0] as Stage | undefined) ?? stage)}>
          {STAGES.map((s) => (
            <ToggleGroupItem key={s.stage} value={s.stage} data-stage={s.stage} className="flex-1 font-normal">
              <HugeiconsIcon icon={s.icon} strokeWidth={2} data-icon="inline-start" />
              {s.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <SidebarContent>
        {/* the glossary and the conversation: places beside the chapters, one group, no label */}
        <SidebarGroup className="px-0">
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton className={QUIET} isActive={middle === "glossary"} aria-current={middle === "glossary" ? "true" : undefined} onClick={glossary.onOpen}>
                <HugeiconsIcon icon={TextFontIcon} strokeWidth={2} />
                <span>Glossary</span>
              </SidebarMenuButton>
              {glossary.undecided > 0 && <SidebarMenuBadge data-glossary-undecided title="Terms with no form decided" className={COUNT}>{glossary.undecided}</SidebarMenuBadge>}
            </SidebarMenuItem>
            <SidebarMenuItem>
              <SidebarMenuButton className={QUIET} isActive={middle === "chat"} aria-current={middle === "chat" ? "true" : undefined} onClick={onChat}>
                <HugeiconsIcon icon={BubbleChatIcon} strokeWidth={2} />
                <span>Chat</span>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
        <SidebarGroup className="px-0">
          <SidebarGroupLabel>Chapters</SidebarGroupLabel>
          <SidebarMenu>
            {chapters.map((chapter) => (
              <SidebarMenuItem key={chapter.id} data-chapter-id={chapter.id}>
                <SidebarMenuButton
                  isActive={middle === "chapter" && chapter.id === selectedId}
                  aria-current={middle === "chapter" && chapter.id === selectedId ? "true" : undefined}
                  className={cn(QUIET, chapter.sourceChangedCount > 0 && stage === "translate" ? "pr-20" : "pr-14")}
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
    </Sidebar>
  )
}
