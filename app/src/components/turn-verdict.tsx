import { Alert02Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import type { Checks, Failure } from "@shared/checks.ts"

/** Which paragraphs: named while they are few. */
const paragraphs = (ids: number[]) => (ids.length > 3 ? `${ids.length} paragraphs` : ids.map((id) => `¶${id}`).join(", "))
const TIMES = ["", "once", "twice", "three times"]

/** A failure in a line: the verdict's, and a write's before it is allowed. */
export function What({ failure: f }: { failure: Failure }) {
  if (f.kind === "note") return <>¶{f.segmentId}: the words {f.noteKind === "author" ? "an author’s" : "a translator’s"} note is placed at, <span lang="ko">“{f.quote}”</span>, are gone</>
  return <>¶{f.segmentId}: “{f.term}” is <span lang="ko">{f.forms[0]}</span> in the glossary</>
}

/** The app's verdict on what Claude wrote in a turn: checked, said in a word; what is left wrong, in the open, for the
 *  translator to see and decide; or that it could not be checked, which is never shown as checked. Paragraphs that have
 *  changed since (`changed`) are said under it: it was given on what they were. */
export function TurnVerdict({ checks, changed = [] }: { checks: Checks; changed?: number[] }) {
  const verdict = <Verdict checks={checks} />
  if (!changed.length) return verdict
  return (
    <>
      {verdict}
      <p data-verdict-changed className="text-xs text-muted-foreground">{paragraphs(changed)} {changed.length === 1 ? "has changed since it was" : "have changed since they were"} checked</p>
    </>
  )
}

function Verdict({ checks: { checked, rounds, error } }: { checks: Checks }) {
  if (error)
    return (
      <div data-verdict="unchecked" className="flex gap-1.5 text-xs text-muted-foreground">
        <HugeiconsIcon icon={Alert02Icon} strokeWidth={2} className="mt-0.5 size-3 shrink-0" />
        <span>{checked.length ? `${paragraphs(checked)} not checked` : "Not checked"}: {error}</span>
      </div>
    )
  const left = rounds.at(-1) ?? []
  if (left.length)
    return (
      <div data-verdict="left" className="flex gap-1.5 text-xs text-destructive">
        <HugeiconsIcon icon={Alert02Icon} strokeWidth={2} className="mt-0.5 size-3 shrink-0" />
        <ul className="flex min-w-0 flex-col gap-0.5">
          {left.map((failure, i) => <li key={i}><What failure={failure} /></li>)}
        </ul>
      </div>
    )
  const back = rounds.length - 1
  return (
    <div data-verdict="passed" className="flex items-center gap-1.5 text-xs text-muted-foreground">
      <HugeiconsIcon icon={Tick02Icon} strokeWidth={2} className="size-3 shrink-0" />
      <span>Checked {paragraphs(checked)}{back > 0 && ` · sent back ${TIMES[back] ?? `${back} times`}`}</span>
    </div>
  )
}
