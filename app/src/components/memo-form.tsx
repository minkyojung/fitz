import { ArrowDown01Icon, ArrowUp02Icon, CommentAdd01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useState } from "react"
import { toast } from "sonner"

import { MEMO_KINDS, type MemoKind } from "@shared/protocol.ts"

import { choice } from "@/components/agent/model-effort"
import { AUDIENCE_NAMES, MEMO_KIND_NAMES } from "@/components/memo-list"
import type { BarControl } from "@/components/selection-bar"
import { Button } from "@/components/ui/button"
import { Kbd } from "@/components/ui/kbd"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { Textarea } from "@/components/ui/textarea"
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group"
import { ApiError, request } from "@/data/api"
import { memoKey } from "@/lib/memo-keys"

/** What words chosen in a paragraph's source or translation offer, in the bar over them: a translation memo — what it is
 *  about, whom it is for (External to begin with: it leaves the app, as a comment in the Word file), and what it says.
 *  `at` is where the words are, in the paragraph's version they were chosen in: the server makes the anchor, and refuses
 *  if the paragraph has changed since. */
export function MemoAction({ segmentId, side, at, bar, onChanged, onWriting }: {
  segmentId: number
  side: "source" | "target"
  at: { start: number; end: number; expectVersion: number }
  bar: BarControl
  onChanged: () => void
  /** Told as the memo begins to be written in the bar: it has the bar to itself. */
  onWriting?: (writing: boolean) => void
}) {
  const [writing, setWriting] = useState(false)
  if (!writing)
    return (
      <Button
        variant="ghost"
        size="xs"
        className="rounded-full"
        onClick={() => {
          // the focus goes into the bar, and the words stop being chosen: the bar stays for what is written
          bar.hold()
          setWriting(true)
          onWriting?.(true)
        }}
      >
        <HugeiconsIcon icon={CommentAdd01Icon} strokeWidth={2} data-icon="inline-start" />
        Memo
      </Button>
    )
  return (
    <MemoForm
      onCancel={bar.done}
      onAdd={async (memo) => {
        try {
          await request("addMemo", { segmentId, side, at, ...memo })
        } catch (e) {
          if (e instanceof ApiError && e.status === 409) toast.warning("The paragraph changed since the words were chosen", { description: "Choose them again." })
          else toast.error("The memo was not added", { description: e instanceof Error ? e.message : String(e) })
        }
        bar.done()
        onChanged()
      }}
    />
  )
}

/** A new memo, written: its words first; under them, in one button, what it is about (Meaning to begin with) and whether
 *  it leaves the app (External to begin with, as a comment in the Word file). Added with the arrow or
 *  ⌘Enter once it has words; Escape lets it go. While the keys are in it, Claude's model keys are the memo's (memo-keys.ts):
 *  ⌃⌘1–3 its kind, ⇧⌘/ whom it is for — taken here, so that the conversation's panel leaves them be. */
export function MemoForm({ onAdd, onCancel }: {
  onAdd: (memo: { kind: MemoKind; external: boolean; body: string }) => void
  onCancel: () => void
}) {
  const [kind, setKind] = useState<MemoKind>("meaning")
  const [external, setExternal] = useState(true)
  const [body, setBody] = useState("")
  const ready = body.trim() !== ""
  const add = () => ready && onAdd({ kind, external, body: body.trim() })
  return (
    <div
      data-memo-form
      className="flex w-80 flex-col gap-1 p-1"
      onKeyDown={(event) => {
        const key = memoKey(event, MEMO_KINDS)
        if (!key) return
        event.preventDefault()
        if ("kind" in key) setKind(key.kind)
        else setExternal((was) => !was)
      }}
    >
      <Textarea
        autoFocus
        value={body}
        lang="ko"
        rows={2}
        aria-label="New memo"
        placeholder="Memo…"
        className="reading min-h-12 rounded-2xl border-none bg-transparent px-2 py-1.5 text-[13px]/relaxed shadow-none focus-visible:ring-0 md:text-[13px]/relaxed dark:bg-transparent"
        onChange={(event) => setBody(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            add()
          } else if (event.key === "Escape") onCancel()
        }}
      />
      <div className="flex items-center gap-0.5">
        <MemoChoice kind={kind} external={external} onKind={setKind} onExternal={setExternal} />
        <Button size="icon-xs" className="ml-auto rounded-full" aria-label="Add memo" title="Add memo (⌘Enter)" disabled={!ready} onClick={add}>
          <HugeiconsIcon icon={ArrowUp02Icon} strokeWidth={2} />
        </Button>
      </div>
    </div>
  )
}

/** What a memo is about and whom it is for, in one button, as the model and its effort are in the place to write to
 *  Claude (agent/model-effort.tsx): the kind in the type's own colour, the audience quieter beside it. It opens on the
 *  kinds, a list with their keys, and under them the audience, one row. Choosing a kind keeps it open, for the audience;
 *  choosing an audience closes it. */
function MemoChoice({ kind, external, onKind, onExternal }: { kind: MemoKind; external: boolean; onKind: (kind: MemoKind) => void; onExternal: (external: boolean) => void }) {
  const [open, setOpen] = useState(false)
  const audience = external ? "external" : "internal"
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<Button variant="ghost" size="sm" className="h-7 min-w-0 gap-1.5 rounded-full px-2 text-xs font-normal tracking-[-0.03em]" aria-label={`Kind and audience: ${MEMO_KIND_NAMES[kind]}, ${AUDIENCE_NAMES[audience]}`} title="Kind ⌃⌘1–3 · External or internal ⇧⌘/" />}>
        <span className="truncate text-foreground">{MEMO_KIND_NAMES[kind]}</span>
        <span className="shrink-0 text-muted-foreground">{AUDIENCE_NAMES[audience]}</span>
        <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={2} className="shrink-0 text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent side="top" align="start" className="flex w-48 flex-col gap-1 p-1">
        <ToggleGroup aria-label="Kind" orientation="vertical" spacing={0.5} className="w-full" value={[kind]} onValueChange={(values) => values[0] && onKind(values[0] as MemoKind)}>
          {MEMO_KINDS.map((k, i) => (
            <ToggleGroupItem key={k} value={k} aria-keyshortcuts={`Control+Meta+${i + 1}`} className={`${choice} w-full justify-between px-2.5`}>
              {MEMO_KIND_NAMES[k]}
              <Kbd aria-hidden className="font-normal group-aria-pressed/toggle:bg-background">⌃⌘{i + 1}</Kbd>
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <ToggleGroup
          aria-label="For"
          spacing={0.5}
          className="w-full border-t pt-1"
          value={[audience]}
          onValueChange={(values) => {
            if (!values[0]) return
            onExternal(values[0] === "external")
            setOpen(false)
          }}
        >
          {(["external", "internal"] as const).map((a) => (
            <ToggleGroupItem key={a} value={a} title={a === "external" ? "Goes out with the Word file, as a comment" : "Stays in the app"} className={`${choice} flex-1 px-0`}>
              {AUDIENCE_NAMES[a]}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </PopoverContent>
    </Popover>
  )
}
