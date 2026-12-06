import { AiMagicIcon, Cancel01Icon, CommandIcon, InformationCircleIcon, PaintBoardIcon, TranslateIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { Fragment, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { cn } from "cn"
import { toast } from "sonner"

import { fitEffort } from "@shared/effort.ts"
import type { ModelChoice } from "@shared/live-protocol.ts"
import { modelName } from "@shared/model-name.ts"
import { DEFAULT_CHOICE, EFFORTS, PRINCIPLES_MAX, THEMES, type About, type Choice, type Principles, type Revealable, type Settings, type Theme } from "@shared/protocol.ts"

import { EFFORT_NAMES } from "@/components/agent/model-effort"
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog"
import { Kbd, KbdGroup } from "@/components/ui/kbd"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Sidebar, SidebarContent, SidebarGroup, SidebarGroupContent, SidebarMenu, SidebarMenuButton, SidebarMenuItem, SidebarProvider } from "@/components/ui/sidebar"
import { Textarea } from "@/components/ui/textarea"
import { request } from "@/data/api"
import { useClaudeAuth } from "@/hooks/use-claude-auth"
import { useDrafts } from "@/hooks/use-drafts"
import { useOfferedModels } from "@/hooks/use-models"
import { useThemeChoice } from "@/hooks/use-theme-choice"
import { SHORTCUTS } from "@/lib/shortcuts"

/** The settings, by section (docs/settings.md §1). */
export type SettingsSection = "appearance" | "agents" | "translation" | "shortcuts" | "about"
const SECTIONS: { section: SettingsSection; label: string; icon: typeof PaintBoardIcon }[] = [
  { section: "appearance", label: "Appearance", icon: PaintBoardIcon },
  { section: "agents", label: "Agents", icon: AiMagicIcon },
  { section: "translation", label: "Translation", icon: TranslateIcon },
  { section: "shortcuts", label: "Shortcuts", icon: CommandIcon },
  { section: "about", label: "About", icon: InformationCircleIcon },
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
        // closed from its header's row (Sections), not from a button laid over its corner
        showCloseButton={false}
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
      {/* the section on the window's own ground, the sections beside it on the sidebar's: the two apart as the window's
          sidebar and its book are (in the dark the dialog's ground is the sidebar's, and nothing told them apart) */}
      <main className="flex h-[min(480px,calc(100svh-2rem))] flex-1 flex-col overflow-hidden bg-background">
        {/* one row with the first section's button: the sidebar group's padding over and under it (SidebarGroup's p-2),
            and a row as tall as the button (SidebarMenuButton's h-9) — where the section is, and the close button. The
            close button is that button's mirror: as tall as the row (size-9), as far in from the dialog's right edge as
            the button is from its left (pr-2), so each stands 8 px from both edges of its corner */}
        <header className="shrink-0 py-2 pr-2 pl-4">
          <div className="flex h-9 items-center gap-2">
            <Breadcrumb className="flex-1">
              <BreadcrumbList>
                <BreadcrumbItem>Settings</BreadcrumbItem>
                <BreadcrumbSeparator />
                <BreadcrumbItem>
                  <BreadcrumbPage>{shown.label}</BreadcrumbPage>
                </BreadcrumbItem>
              </BreadcrumbList>
            </Breadcrumb>
            <DialogClose render={<Button variant="ghost" size="icon" className="bg-secondary" />}>
              <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
              <span className="sr-only">Close</span>
            </DialogClose>
          </div>
        </header>
        <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4 pt-2">
          {section === "appearance" ? <Appearance /> : section === "agents" ? <Agents /> : section === "translation" ? <Translation /> : section === "shortcuts" ? <Shortcuts /> : <AboutSection />}
        </div>
      </main>
    </SidebarProvider>
  )
}

/** A list's items go in a SelectGroup, as shadcn's own examples have them: it alone holds the space between the items
 *  and the list's edge (p-1.5); without it they lay against the edge, the chosen one's ground in the list's corner. */

/** How a row's list opens: below its control, flush with the control's right edge, as a dropdown does — not laid over
 *  it with the chosen item where the control is (Base UI's default, a Mac pop-up menu's way, which covered the control
 *  and stood out past the card). The controls are at the rows' right, so the list opens leftward, inside the card. */
const BELOW = { alignItemWithTrigger: false, align: "end" } as const

/** A card of settings: one row under another, a hairline between — each section's settings laid out alike. */
function Group({ className, ...props }: React.ComponentProps<"div">) {
  return <div className={cn("flex flex-col divide-y divide-border rounded-2xl bg-muted/50 px-4", className)} {...props} />
}

/** One setting: what it is and, quieter, a line on it; its control on the right. */
function Row({ title, description, children, className, ...props }: { title: ReactNode; description?: ReactNode; children?: ReactNode } & Omit<React.ComponentProps<"div">, "title">) {
  return (
    <div className={cn("flex items-center gap-4 py-3", className)} {...props}>
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <div className="font-medium">{title}</div>
        {description && <div className="text-muted-foreground">{description}</div>}
      </div>
      {children && <div className="flex shrink-0 items-center gap-2">{children}</div>}
    </div>
  )
}

const THEME_NAMES: Record<Theme, string> = { system: "System", light: "Light", dark: "Dark" }

/** The window's theme, the same as View ▸ Appearance: either changes it, and both show what it is. While it is not yet
 *  known nothing is chosen; with no shell to change it (the server run alone), none can be. */
function Appearance() {
  const { theme, choose } = useThemeChoice()
  return (
    <Group>
      <Row data-theme-choice title="Theme" description={theme === null ? "Set in the fitz app" : "Also in View ▸ Appearance"}>
        <Select
          items={THEME_NAMES}
          value={theme ?? null}
          disabled={!theme}
          onValueChange={(next) => {
            if (next) choose(next as Theme)
          }}
        >
          <SelectTrigger aria-label="Theme" className="w-32"><SelectValue /></SelectTrigger>
          <SelectContent {...BELOW}><SelectGroup>{THEMES.map((t) => <SelectItem key={t} value={t}>{THEME_NAMES[t]}</SelectItem>)}</SelectGroup></SelectContent>
        </Select>
      </Row>
    </Group>
  )
}

/** How Claude Code is signed in, as it says itself (server/agent/auth.ts): only whether, and how — never the account's
 *  email or organization. Signed out, its own sign-in is offered, in Terminal, and asked after again as the window has
 *  the focus again (use-claude-auth.ts). */
function Account() {
  const { auth, asked, signIn, opened } = useClaudeAuth(0)
  const said = !asked
    ? "Checking…"
    : auth === null
      ? "Can't be checked right now"
      : !auth.loggedIn
        ? opened ? "Finish signing in in Terminal, then come back" : "Not signed in"
        : auth.method === "claude.ai" ? "Signed in with your Claude account" : auth.method === "apiKey" ? "Signed in with an API key, billed by use" : `Signed in (${auth.method})`
  return (
    <Row data-account title="Claude account" description={<span data-account-status>{said}</span>}>
      {auth?.loggedIn === false && <Button size="sm" variant="outline" onClick={() => void signIn()}>Sign in</Button>}
    </Row>
  )
}

/** A model and effort as they are said: "Opus 5.5 · Medium". */
const said = (choice: Choice, models: readonly ModelChoice[] | null | undefined) => `${models?.find((m) => m.value === choice.model)?.name ?? modelName(choice.model)} · ${EFFORT_NAMES[choice.effort]}`

const STARTS = { last: "Model chosen last", fixed: "Always the same" }

/** Claude Code's sign-in, and what a new conversation starts with (docs/settings.md §2.2): the model and effort chosen
 *  last, or always the same. Read as the section opens — the server keeps the one chosen last as it is chosen — and
 *  each change kept at once, one at a time, in the order made. */
function Agents() {
  const models = useOfferedModels()
  const [kept, setKept] = useState<Pick<Settings, "lastChoice" | "newConversationChoice">>()
  const read = useCallback(() => {
    request("getSettings", {}).then(
      ({ lastChoice, newConversationChoice }) => setKept({ lastChoice, newConversationChoice }),
      (e: unknown) => toast.error("The settings could not be read", { description: e instanceof Error ? e.message : String(e) }),
    )
  }, [])
  useEffect(read, [read])
  const saving = useRef<Promise<unknown>>(Promise.resolve())
  const choose = (newConversationChoice: Choice | null) => {
    setKept((was) => was && { ...was, newConversationChoice })
    // kept as the page goes too (keepalive); not kept, it is as the server has it
    saving.current = saving.current.then(() =>
      request("saveSettings", { newConversationChoice }, undefined, true).catch((e: unknown) => {
        toast.error("The setting was not kept", { description: e instanceof Error ? e.message : String(e) })
        read()
      }),
    )
  }

  const last = kept?.lastChoice ?? DEFAULT_CHOICE
  const fixed = kept?.newConversationChoice ?? null
  // the one shown in the lists: the one set, or — not set — the one it would be set to
  const shown = fixed ?? last
  const offered = models ?? []
  // a model not offered (or not yet known to be) is still shown as the one chosen
  const listed = offered.some((m) => m.value === shown.model) ? offered : [{ value: shown.model, name: modelName(shown.model), efforts: [...EFFORTS] }, ...offered]
  const efforts = listed.find((m) => m.value === shown.model)!.efforts
  const gone = fixed !== null && !!models && !models.some((m) => m.value === fixed.model)
  return (
    <>
      <Group>
        <Account />
      </Group>
      {kept && (
        <Group data-new-conversation>
          <Row title="New conversations" description={fixed ? undefined : <span data-last-choice>{kept.lastChoice ? said(last, models) : `${said(last, models)}, the default`}</span>}>
            <Select items={STARTS} value={fixed ? "fixed" : "last"} onValueChange={(value) => choose(value === "fixed" ? shown : null)}>
              <SelectTrigger aria-label="New conversations start with" className="w-44"><SelectValue /></SelectTrigger>
              <SelectContent {...BELOW}>
                <SelectGroup>
                  <SelectItem value="last">{STARTS.last}</SelectItem>
                  <SelectItem value="fixed">{STARTS.fixed}</SelectItem>
                </SelectGroup>
              </SelectContent>
            </Select>
          </Row>
          {fixed && (
            <Row title="Model" description={gone ? <span data-choice-gone>{modelName(fixed.model)} is no longer offered. New ones start with {said(DEFAULT_CHOICE, models)}</span> : undefined}>
              <Select
                items={Object.fromEntries(listed.map((m) => [m.value, m.name]))}
                value={shown.model}
                onValueChange={(model) => {
                  const to = listed.find((m) => m.value === model)
                  if (to) choose({ model: to.value, effort: fitEffort(to.efforts, shown.effort) })
                }}
              >
                <SelectTrigger aria-label="Model" className="w-36"><SelectValue /></SelectTrigger>
                <SelectContent {...BELOW}><SelectGroup>{listed.map((m) => <SelectItem key={m.value} value={m.value}>{m.name}</SelectItem>)}</SelectGroup></SelectContent>
              </Select>
              <Select
                items={EFFORT_NAMES}
                value={shown.effort}
                onValueChange={(effort) => {
                  if (effort) choose({ model: shown.model, effort })
                }}
              >
                <SelectTrigger aria-label="Effort" className="w-32"><SelectValue /></SelectTrigger>
                {/* every effort, those the model cannot run at not to be chosen: a list that changed under the one chosen
                    would have Base UI put back the one it began with, unasked */}
                <SelectContent {...BELOW}><SelectGroup>{EFFORTS.map((e) => <SelectItem key={e} value={e} disabled={efforts.length > 0 && !efforts.includes(e)}>{EFFORT_NAMES[e]}</SelectItem>)}</SelectGroup></SelectContent>
              </Select>
            </Row>
          )}
        </Group>
      )}
    </>
  )
}

/** The translator's principles (docs/settings.md §2.3): the book's, or the app's own while it keeps none. Written here
 *  and saved with Save (⌘↩); what is written and not yet saved is kept as other unsaved words are (lib/drafts.ts), and
 *  opens again with the section. A new conversation is begun with what is saved; one begun before keeps its own. */
function Translation() {
  const drafts = useDrafts()
  const [saved, setSaved] = useState<Principles>()
  const [text, setText] = useState<string>()
  useEffect(() => {
    request("getPrinciples", {}).then(
      (now) => {
        setSaved(now)
        setText(drafts.principles() ?? now.text ?? now.standard)
      },
      (e: unknown) => toast.error("The principles could not be read", { description: e instanceof Error ? e.message : String(e) }),
    )
  }, [drafts])
  if (!saved || text === undefined) return null

  const current = saved.text ?? saved.standard
  const unsaved = text !== current
  const write = (next: string) => {
    setText(next)
    drafts.setPrinciples(next === current ? null : next)
  }
  const save = () => {
    if (!unsaved) return
    // the app's own, written back: none kept, so that the app's own stand as they are
    request("setPrinciples", { text: text === saved.standard ? null : text }).then(
      (now) => {
        setSaved(now)
        drafts.setPrinciples(null)
        toast.success("Principles saved", { description: "New conversations begin with them." })
      },
      (e: unknown) => toast.error("The principles were not saved", { description: e instanceof Error ? e.message : String(e) }),
    )
  }
  return (
    <Group data-principles>
      <Row title="Translation principles" description="Claude follows these in new conversations" />
      <div className="flex flex-col gap-3 py-3">
        <Textarea
          aria-label="Translation principles"
          lang="ko"
          value={text}
          maxLength={PRINCIPLES_MAX}
          // Korean wraps between its words, as the book's text does (index.css)
          className="min-h-48 break-keep"
          onChange={(event) => write(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
              event.preventDefault()
              save()
            }
          }}
        />
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" disabled={text === saved.standard} onClick={() => write(saved.standard)}>Restore default</Button>
          <span className="flex-1" />
          {unsaved && <span data-principles-unsaved className="text-xs text-muted-foreground">Unsaved</span>}
          <Button variant="outline" size="sm" disabled={!unsaved} onClick={() => write(current)}>Discard</Button>
          <Button size="sm" disabled={!unsaved} onClick={save}>Save</Button>
        </div>
      </div>
    </Group>
  )
}

/** The keys that do things in fitz (lib/shortcuts.ts), a card for each place they work: what, then the keys. */
function Shortcuts() {
  return (
    <>
      {SHORTCUTS.map(({ group, shortcuts }) => (
        <section key={group} data-shortcut-group={group} className="flex flex-col gap-1.5">
          <h3 className="px-1 text-xs font-medium text-muted-foreground">{group}</h3>
          <Group>
            {shortcuts.map(({ what, keys }) => (
              <Row key={what} data-shortcut className="py-2.5" title={<span className="font-normal">{what}</span>}>
                {/* the keys pressed together, side by side; another way to the same, after a slash */}
                {keys.map((key, i) => (
                  <Fragment key={key.join("")}>
                    {i > 0 && <span aria-hidden className="text-muted-foreground">/</span>}
                    <KbdGroup>{key.map((part) => <Kbd key={part}>{part}</Kbd>)}</KbdGroup>
                  </Fragment>
                ))}
              </Row>
            ))}
          </Group>
        </section>
      ))}
    </>
  )
}

/** The places of the book's, as About names them; the log only when there is a shell, which keeps it. */
const PLACES: { what: Revealable; label: string; path: (about: About) => string | null }[] = [
  { what: "book", label: "Book", path: (about) => about.book },
  { what: "backups", label: "Backups", path: (about) => about.backups },
  { what: "logs", label: "Log", path: (about) => about.logs },
]

/** This app, and where it keeps the book (server/about.ts): each place shown in Finder by the shell, asked by name. */
function AboutSection() {
  const [about, setAbout] = useState<About>()
  useEffect(() => {
    request("about", {}).then(setAbout, (e: unknown) => toast.error("What this app is could not be read", { description: e instanceof Error ? e.message : String(e) }))
  }, [])
  if (!about) return null
  const show = (what: Revealable) =>
    request("reveal", { what }).catch((e: unknown) => toast.error("It could not be shown in Finder", { description: e instanceof Error ? e.message : String(e) }))
  return (
    <div data-about className="flex flex-col gap-4">
      <Group>
        <Row title="fitz"><span data-version className="text-muted-foreground tabular-nums">{about.version}</span></Row>
        <Row title="Claude Code"><span data-claude-code className="text-muted-foreground tabular-nums">{about.claudeCode ?? "Unknown"}</span></Row>
      </Group>
      <Group>
        {PLACES.map(({ what, label, path }) => {
          const where = path(about)
          if (where === null) return null
          return (
            <Row key={what} data-place={what} title={label} description={<span className="font-mono text-xs break-all">{where}</span>}>
              {about.reveal && <Button size="sm" variant="outline" onClick={() => void show(what)}>Show in Finder</Button>}
            </Row>
          )
        })}
      </Group>
    </div>
  )
}
