import type { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import type { Tooltip as TooltipPrimitive } from "@base-ui/react/tooltip"
import type { ReactNode } from "react"

import type { Memo } from "@shared/protocol.ts"

import { MemoWords } from "@/components/tinted-words"
import { PopoverTrigger } from "@/components/ui/popover"
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip"

/** Which memos a press on words opens: those on the words pressed, by number. */
export interface MemoPayload { ids: number[] }
export type MemoPopoverHandle = PopoverPrimitive.Handle<MemoPayload>
/** The popover a chapter's memos are read and changed in, and the tooltip that says them: one of each for all their
 *  words. */
export interface MemoHandles { popover: MemoPopoverHandle; tip: TooltipPrimitive.Handle<Memo[]> }

/** Words of a paragraph that memos are on: what they say told when the words are pointed at, the memos opened when they
 *  are pressed — not the translation's editor, nor a term the words are in. Not a stop for Tab, as a term is not: words
 *  that can be focused cannot be where a selection begins. */
export function MemoMark({ memos, told, handles, children }: {
  /** The memos on these words, as they are listed. */
  memos: Memo[]
  /** Whether what they say is told already, by the term these words are in: pointed at, they are pointed at too. */
  told: boolean
  handles: MemoHandles
  children: ReactNode
}) {
  const done = memos.every((memo) => memo.done)
  return (
    <TooltipTrigger
      handle={handles.tip}
      payload={memos}
      delay={300}
      disabled={told}
      render={
        <PopoverTrigger
          handle={handles.popover}
          payload={{ ids: memos.map((memo) => memo.id) }}
          nativeButton={false}
          onClick={(event) => {
            // words dragged over are a selection, not a wish to open the memos
            if (!window.getSelection()?.isCollapsed) return event.preventBaseUIHandler()
            event.stopPropagation()
          }}
          render={(props) => <MemoWords {...props} tabIndex={undefined} role={undefined} done={done} className="cursor-pointer" />}
        />
      }
    >
      {children}
    </TooltipTrigger>
  )
}

/** What memos say, as a tooltip says it: each memo's words, a few lines at most. */
export function MemosSaid({ memos }: { memos: Memo[] }) {
  return (
    <div data-memos-said className="flex flex-col gap-1">
      {memos.map((memo) => (
        <p key={memo.id} lang="ko" className="line-clamp-4 whitespace-pre-line">{memo.body}</p>
      ))}
    </div>
  )
}

/** The one tooltip of a chapter's memos. */
export function MemoTip({ handle }: { handle: MemoHandles["tip"] }) {
  return (
    <Tooltip handle={handle}>
      {({ payload }) => (
        <TooltipContent>
          <MemosSaid memos={(payload ?? []) as Memo[]} />
        </TooltipContent>
      )}
    </Tooltip>
  )
}
