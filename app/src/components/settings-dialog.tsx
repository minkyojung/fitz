import { AiMagicIcon, CommandIcon, InformationCircleIcon, PaintBoardIcon, TranslateIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useLayoutEffect, useState } from "react"

import { THEMES, type Theme } from "@shared/protocol.ts"

import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Field, FieldDescription, FieldTitle } from "@/components/ui/field"
import { Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider } from "@/components/ui/sidebar"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { useThemeChoice } from "@/hooks/use-theme-choice"

/** The settings, by section (docs/settings.md §1). */
export type SettingsSection = "appearance" | "agents" | "translation" | "shortcuts" | "about"
const SECTIONS: { section: SettingsSection; label: string; icon: typeof PaintBoardIcon; what: string }[] = [
  { section: "appearance", label: "Appearance", icon: PaintBoardIcon, what: "How the window looks." },
  { section: "agents", label: "Agents", icon: AiMagicIcon, what: "The model a new conversation starts with, and the account Claude Code is signed in to." },
  { section: "translation", label: "Translation", icon: TranslateIcon, what: "The principles Claude follows in the Korean it writes." },
  { section: "shortcuts", label: "Shortcuts", icon: CommandIcon, what: "The keys that do things in fitz." },
  { section: "about", label: "About", icon: InformationCircleIcon, what: "This app, and where it keeps the book." },
]

/** The keys that may reach the window behind: Escape closes the dialog (Base UI hears it on the document), Tab moves
 *  among its controls. */
const PASSING = new Set(["Escape", "Tab"])

/** The settings, in a dialog with its sections down the side (shadcn's sidebar-13). While it is open, no key goes on
 *  to the window behind it: the window's own (⌘L, ⌘[, ⌘Z, ⌘B, ⌃⌘1…), heard on the window, must not change what is
 *  behind. Two ways, as a key may come from either side: one pressed in the dialog stops on its way out of it, after
 *  the dialog's own controls have had it; one that comes from outside it — pressed as it opens, before the focus is
 *  taken into it — is stopped on the window as it comes in, before anything there hears it. What the dialog holds is
 *  made as it opens, and gone once it is closed: it opens on its first section. */
export function SettingsDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  // a layout effect: in place before the next key, whenever it comes
  useLayoutEffect(() => {
    if (!open) return
    const stop = (event: KeyboardEvent) => {
      if (PASSING.has(event.key)) return
      if (event.target instanceof Element && event.target.closest("[data-settings]")) return
      event.stopPropagation()
    }
    window.addEventListener("keydown", stop, { capture: true })
    return () => window.removeEventListener("keydown", stop, { capture: true })
  }, [open])
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-settings
        className="overflow-hidden p-0 sm:max-w-[min(700px,calc(100%-2rem))] lg:max-w-[800px]"
        onKeyDown={(event) => {
          if (!PASSING.has(event.key)) event.stopPropagation()
        }}
      >
        <DialogTitle className="sr-only">Settings</DialogTitle>
        <DialogDescription className="sr-only">fitz's settings, by section.</DialogDescription>
        <Sections />
      </DialogContent>
    </Dialog>
  )
}

function Sections() {
  const [section, setSection] = useState<SettingsSection>("appearance")
  const shown = SECTIONS.find((s) => s.section === section)!
  // the sections stay at the side however narrow the window: at its least (720) the dialog is still 688 wide
  return (
    <SidebarProvider className="min-h-0 items-start" style={{ "--sidebar-width": "12rem" } as React.CSSProperties}>
      <Sidebar collapsible="none">
        <SidebarContent>
          <SidebarGroup>
            <SidebarGroupContent>
              <SidebarMenu>
                {SECTIONS.map((s) => (
                  <SidebarMenuItem key={s.section} data-settings-section={s.section}>
                    <SidebarMenuButton isActive={s.section === section} aria-current={s.section === section ? "true" : undefined} onClick={() => setSection(s.section)}>
                      <HugeiconsIcon icon={s.icon} strokeWidth={2} />
                      <span>{s.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </SidebarContent>
      </Sidebar>
      <main className="flex h-[min(480px,calc(100svh-2rem))] flex-1 flex-col overflow-hidden">
        <header className="flex h-16 shrink-0 items-center gap-2 px-4">
          <Breadcrumb>
            <BreadcrumbList>
              <BreadcrumbItem>Settings</BreadcrumbItem>
              <BreadcrumbSeparator />
              <BreadcrumbItem>
                <BreadcrumbPage>{shown.label}</BreadcrumbPage>
              </BreadcrumbItem>
            </BreadcrumbList>
          </Breadcrumb>
        </header>
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4 pt-0">
          {section === "appearance" ? <Appearance /> : <p className="text-muted-foreground">{shown.what}</p>}
        </div>
      </main>
    </SidebarProvider>
  )
}

const THEME_NAMES: Record<Theme, string> = { system: "System", light: "Light", dark: "Dark" }

/** The window's theme, the same as View ▸ Appearance: either changes it, and both show what it is. While it is not yet
 *  known nothing is chosen; with no shell to change it (the server run alone), none can be. */
function Appearance() {
  const { theme, choose } = useThemeChoice()
  return (
    <Field data-theme-choice>
      <FieldTitle id="theme-title">Theme</FieldTitle>
      <ToggleGroup
        aria-labelledby="theme-title"
        spacing={0.5}
        disabled={!theme}
        value={theme ? [theme] : []}
        onValueChange={(values) => {
          // pressing the one chosen again leaves it chosen
          if (values[0]) choose(values[0] as Theme)
        }}
      >
        {THEMES.map((t) => (
          <ToggleGroupItem key={t} value={t} className="px-3">
            {THEME_NAMES[t]}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <FieldDescription>{theme === null ? "Chosen in fitz's app window. Here the Mac's own appearance is followed." : "System follows the Mac's own appearance. Also in View ▸ Appearance."}</FieldDescription>
    </Field>
  )
}
