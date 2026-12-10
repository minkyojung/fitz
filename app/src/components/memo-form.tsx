import { ArrowUp02Icon, CommentAdd01Icon, Globe02Icon, LockIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useState } from "react"
import { toast } from "sonner"

import { MEMO_KINDS, type MemoKind } from "@shared/protocol.ts"

import { MEMO_KIND_NAMES } from "@/components/memo-list"
import type { BarControl } from "@/components/selection-bar"
import { Button } from "@/components/ui/button"
import { Textarea } from "@/components/ui/textarea"
import { Toggle } from "@/components/ui/toggle"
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

/** A new memo, written: its words first; under them what it is about (Meaning to begin with) and whether it leaves the
 *  app (External to begin with, as a comment in the Word file; the lock keeps it in the app). Added with the arrow or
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
        <ToggleGroup aria-label="Kind" spacing={0.5} value={[kind]} onValueChange={(values) => values[0] && setKind(values[0] as MemoKind)}>
          {MEMO_KINDS.map((k) => (
            <ToggleGroupItem key={k} value={k} size="sm" title={`${MEMO_KIND_NAMES[k]} (⌃⌘${MEMO_KINDS.indexOf(k) + 1})`} aria-keyshortcuts={`Control+Meta+${MEMO_KINDS.indexOf(k) + 1}`} className="h-6 min-w-0 rounded-full px-2 text-xs text-muted-foreground aria-pressed:text-foreground">{MEMO_KIND_NAMES[k]}</ToggleGroupItem>
          ))}
        </ToggleGroup>
        <Toggle
          size="sm"
          className="ml-auto size-6 min-w-6 rounded-full p-0 text-muted-foreground aria-pressed:text-foreground"
          pressed={!external}
          onPressedChange={(internal) => setExternal(!internal)}
          aria-label="Internal"
          aria-keyshortcuts="Shift+Meta+/"
          title={external ? "External: goes out with the Word file, as a comment (⇧⌘/ keeps it in the app)" : "Internal: stays in the app (⇧⌘/ lets it go out)"}
        >
          <HugeiconsIcon icon={external ? Globe02Icon : LockIcon} strokeWidth={2} className="size-3.5" />
        </Toggle>
        <Button size="icon-xs" className="rounded-full" aria-label="Add memo" title="Add memo (⌘Enter)" disabled={!ready} onClick={add}>
          <HugeiconsIcon icon={ArrowUp02Icon} strokeWidth={2} />
        </Button>
      </div>
    </div>
  )
}
