import type { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip"

import { acceptedForms } from "@shared/glossary-rule.ts"
import type { GlossaryTerm } from "@shared/protocol.ts"

import type { TermHandle } from "@/components/term-form"
import { PopoverTrigger } from "@/components/ui/popover"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"
import { cn } from "@/lib/utils"

/** What is said of a term pointed at: its agreed forms, or that they are missing. */
interface TermNote { term: string; said: string }
export type TermTipHandle = TooltipPrimitive.Handle<TermNote[]>
/** The popover a term is changed in, and the tooltip it is told by: one of each for all the marks of a chapter. */
export interface TermHandles { form: TermHandle; tip: TermTipHandle }

/** A glossary term in the source: told when it is pointed at, changed when it is clicked. Terms that overlap are one mark,
 *  red if any of them is missing from the translation. Not a stop for Tab: a chapter has hundreds. */
export function TermMark({ entries, missing, handles, children }: {
  /** The terms at this place, the longest first. */
  entries: GlossaryTerm[]
  /** Those of the paragraph whose translation has none of their forms. */
  missing: ReadonlySet<GlossaryTerm>
  handles: TermHandles
  children: React.ReactNode
}) {
  const [named] = entries as [GlossaryTerm, ...GlossaryTerm[]]
  const gone = entries.filter((entry) => missing.has(entry)).map((entry) => entry.term)
  const undecided = entries.every((entry) => !entry.translation)
  const notes = entries.map((entry) => ({
    term: entry.term,
    said: missing.has(entry) ? `${entry.translation} is not in the translation` : entry.translation ? acceptedForms(entry).join(" · ") : "Not decided yet",
  }))
  return (
    <TooltipTrigger
      handle={handles.tip}
      payload={notes}
      delay={300}
      render={
        <PopoverTrigger
          handle={handles.form}
          payload={{ term: named.term }}
          nativeButton={false}
          onClick={(event) => {
            // words dragged over are a selection, not a wish to open the term
            if (!window.getSelection()?.isCollapsed) event.preventBaseUIHandler()
          }}
          // not focusable at all, not even by a click: words that can be focused cannot be where a selection begins
          render={(props) => (
            <mark
              {...props}
              tabIndex={undefined}
              role={undefined}
              data-term={named.term}
              data-term-trigger={named.term}
              data-missing={gone.length ? gone.join("|") : undefined}
              data-undecided={undecided || undefined}
              className={cn(
                "cursor-pointer bg-transparent text-inherit underline decoration-dotted underline-offset-4",
                gone.length ? "decoration-destructive decoration-solid" : undecided ? "decoration-muted-foreground/30" : "decoration-muted-foreground/70",
              )}
            />
          )}
        />
      }
    >
      {children}
    </TooltipTrigger>
  )
}

/** The one tooltip of a chapter's terms. */
export function TermTip({ handle }: { handle: TermTipHandle }) {
  return (
    <Tooltip handle={handle}>
      {({ payload }) => {
        const notes = (payload ?? []) as TermNote[]
        return (
          <TooltipContent>
            <div className="flex flex-col gap-0.5">
              {notes.map((note, i) => (
                <div key={i}>
                  {notes.length > 1 && <span lang="en" className="opacity-70">{note.term}: </span>}
                  <span lang="ko">{note.said}</span>
                </div>
              ))}
            </div>
          </TooltipContent>
        )
      }}
    </Tooltip>
  )
}
