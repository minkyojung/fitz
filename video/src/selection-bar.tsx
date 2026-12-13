import type { ReactNode } from "react"

import type { BarControl } from "@/components/selection-bar"

/** What an action in the bar may ask of it: nothing happens in a still. */
export const stillBar: BarControl = { done: () => {}, hold: () => {} }

/** The bar over words chosen (selection-bar.tsx), where it stands: above them, its middle over theirs, 6 px off
 *  (`at`: the middle of the words' top) — its surface, ring and shadow as the bar's popup has them, round as a pill
 *  while it holds buttons. The popup itself follows the browser's selection and a press of the mouse, which no still
 *  has: what it holds is the app's own (NoteActions, MemoAction, MemoForm). */
export function Bar({ at, children }: { at: { x: number; y: number }; children: ReactNode }) {
  return (
    <div className="absolute z-40 -translate-x-1/2 -translate-y-full" style={{ left: at.x, top: at.y - 6 }}>
      <div data-selection-bar className="relative flex items-center gap-1 rounded-full bg-popover p-1 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/5 has-[textarea]:rounded-3xl dark:ring-foreground/10">
        {children}
      </div>
    </div>
  )
}
