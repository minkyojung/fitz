import { Delete02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useRef, useState } from "react"
import { toast } from "sonner"

import type { MemoInPlace } from "@shared/memo-marks.ts"
import { MEMO_KINDS, type Memo, type MemoKind } from "@shared/protocol.ts"

import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"
import { ApiError, request } from "@/data/api"

/** What a memo is about, as it is said (docs/understanding.md §2.2). */
export const MEMO_KIND_NAMES: Record<MemoKind, string> = { meaning: "Meaning", fact: "Fact", wording: "Wording" }
/** Whom a memo is for: it leaves the app (a comment in the Word file), or stays in it. */
export const AUDIENCE_NAMES = { external: "External", internal: "Internal" } as const
const SIDE_NAMES: Record<Memo["side"], string> = { source: "Source", target: "Translation" }
/** The lists open under what they are chosen in, their right edges together (as the settings' do). */
const BELOW = { alignItemWithTrigger: false, align: "end" } as const
/** A select as small as a line of the list: its words, its ground only as it is pointed at. */
const SMALL = "h-6 gap-1 rounded-full bg-transparent px-2 text-xs data-[size=sm]:h-6 hover:bg-input/50 [&_svg:not([class*='size-'])]:size-3.5"

/** A paragraph's translation memos under it, beside its notes: what each is about, whether it is decided, whom it is for,
 *  the words it is on, and what it says — each changed in place, saved as it is changed; taken away with the bin (⌘Z
 *  brings it back). */
export function MemoList({ memos, onChanged }: { memos: MemoInPlace[]; onChanged: () => void }) {
  if (!memos.length) return null
  return (
    <ul data-memos aria-label="Memos" className="flex flex-col gap-2 border-t border-dashed pt-2">
      {memos.map((m) => <MemoItem key={m.memo.id} placed={m} onChanged={onChanged} />)}
    </ul>
  )
}

function MemoItem({ placed: { memo, at, gone }, onChanged }: { placed: MemoInPlace; onChanged: () => void }) {
  /** One change of what the memo is, saved at once; refused, said so, and the memo as the server has it again. */
  const set = async (some: { kind?: MemoKind; done?: boolean; external?: boolean }) => {
    try {
      await request("setMemo", { id: memo.id, ...some })
    } catch (e) {
      toast.error("The memo was not changed", { description: e instanceof Error ? e.message : String(e) })
    }
    onChanged()
  }
  const remove = async () => {
    try {
      await request("deleteMemo", { id: memo.id, was: memo.body })
    } catch (e) {
      toast.error("The memo was not taken away", { description: e instanceof Error ? e.message : String(e) })
    }
    onChanged()
  }
  return (
    <li data-memo-id={memo.id} data-done={memo.done || undefined} className="flex flex-col gap-1 text-xs">
      <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
        <Checkbox checked={memo.done} aria-label="Done" title={memo.done ? "Done: decided" : "To do: not decided yet"} onCheckedChange={(done) => void set({ done })} />
        <Select items={MEMO_KIND_NAMES} value={memo.kind} onValueChange={(kind) => kind && void set({ kind: kind as MemoKind })}>
          <SelectTrigger size="sm" aria-label="Kind" className={SMALL}><SelectValue placeholder="No kind" /></SelectTrigger>
          <SelectContent {...BELOW}><SelectGroup>{MEMO_KINDS.map((k) => <SelectItem key={k} value={k}>{MEMO_KIND_NAMES[k]}</SelectItem>)}</SelectGroup></SelectContent>
        </Select>
        <span aria-hidden>·</span>
        <span data-memo-place className="min-w-0 truncate">
          {SIDE_NAMES[memo.side]} {at !== null && memo.anchor ? <span lang={memo.side === "source" ? "en" : "ko"}>“{memo.anchor.exact}”</span> : gone ? "· words gone" : ""}
        </span>
        <Select items={AUDIENCE_NAMES} value={memo.external ? "external" : "internal"} onValueChange={(to) => void set({ external: to === "external" })}>
          <SelectTrigger size="sm" aria-label="For" className={`${SMALL} ml-auto shrink-0`}><SelectValue /></SelectTrigger>
          <SelectContent {...BELOW}>
            <SelectGroup>
              <SelectItem value="external">{AUDIENCE_NAMES.external}</SelectItem>
              <SelectItem value="internal">{AUDIENCE_NAMES.internal}</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
        <Button variant="ghost" size="icon-xs" className="shrink-0" aria-label="Delete memo" title="Delete memo" onClick={() => void remove()}>
          <HugeiconsIcon icon={Delete02Icon} strokeWidth={2} />
        </Button>
      </div>
      <MemoField memo={memo} onChanged={onChanged} />
    </li>
  )
}

/** The memo's words as they are written: the server's while nothing is being written. Left, or ⌘Enter: saved, on top of
 *  what this field last knew the server to hold — changed elsewhere meanwhile, the server refuses, and what was written
 *  stays with the reason, to be saved again on top. Escape: dropped. Never blank: a memo with nothing to say is taken away. */
function MemoField({ memo, onChanged }: { memo: Memo; onChanged: () => void }) {
  const [text, setText] = useState(memo.body)
  const [writing, setWriting] = useState(false)
  /** What the server holds, as far as this field knows: the save is refused if it is something else. */
  const [known, setKnown] = useState(memo.body)
  const [clashed, setClashed] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)
  const dropping = useRef(false)
  // what the server holds now, shown while nothing is being written or kept
  const [seen, setSeen] = useState(memo.body)
  if (memo.body !== seen) {
    setSeen(memo.body)
    if (!writing && !clashed && text === known) {
      setText(memo.body)
      setKnown(memo.body)
    }
  }
  const save = async () => {
    const body = text.trim()
    const was = clashed ? memo.body : known
    if (body === was && !clashed) return
    if (!body) {
      setText(was)
      setProblem("A memo can't be empty: delete it instead.")
      return
    }
    try {
      await request("setMemo", { id: memo.id, body, was })
      setKnown(body)
      setClashed(false)
      setProblem(null)
      onChanged()
    } catch (e) {
      if (e instanceof ApiError && e.status === 409) {
        setClashed(true)
        setProblem(null)
        onChanged()
      } else setProblem(e instanceof Error ? e.message : String(e))
    }
  }
  return (
    <>
      <Textarea
        value={text}
        lang="ko"
        rows={1}
        aria-label="Memo"
        className="reading min-h-0 rounded-md bg-transparent px-2 py-1 text-[13px]/relaxed hover:bg-input/50 focus-visible:bg-input/50 md:text-[13px]/relaxed"
        onChange={(event) => setText(event.target.value)}
        onFocus={() => setWriting(true)}
        onBlur={() => {
          setWriting(false)
          if (dropping.current) {
            dropping.current = false
            return
          }
          void save()
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            event.preventDefault()
            event.currentTarget.blur()
          } else if (event.key === "Escape") {
            event.preventDefault()
            dropping.current = true
            setText(memo.body)
            setKnown(memo.body)
            setClashed(false)
            setProblem(null)
            event.currentTarget.blur()
          }
        }}
      />
      {(clashed || problem) && (
        <p data-memo-problem role="status" className="text-destructive">
          {clashed ? `Changed elsewhere meanwhile; it is now “${memo.body}”. What you wrote is kept: save it again to put it on top.` : problem}
        </p>
      )}
    </>
  )
}
