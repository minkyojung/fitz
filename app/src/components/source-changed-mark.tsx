import { useState } from "react"
import { toast } from "sonner"

import { DiffWords } from "@/components/diff-words"
import { Button } from "@/components/ui/button"
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover"
import { request } from "@/data/api"

/** A mark on a paragraph whose source changed under its translation when the book moved to another edition. It opens
 *  what changed, word by word, and a way to say the translation has been looked at against it — which takes the mark away. */
export function SourceChangedMark({ segmentId, before, after, onSeen }: {
  segmentId: number
  /** The source the paragraph was translated from. */
  before: string
  /** The source it has now. */
  after: string
  /** Called once the server has kept that it was looked at. */
  onSeen: () => void
}) {
  const [open, setOpen] = useState(false)
  const seen = async () => {
    try {
      await request("seenSourceChange", { id: segmentId })
      setOpen(false)
      onSeen()
    } catch (e) {
      toast.error("That it was looked at could not be kept", { description: e instanceof Error ? e.message : String(e) })
    }
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        data-source-changed
        // a click here is not a click on the paragraph
        onClick={(event) => event.stopPropagation()}
        render={<Button variant="outline" size="xs" className="self-start text-muted-foreground" />}
      >
        Source changed
      </PopoverTrigger>
      <PopoverContent align="start" className="flex w-[min(36rem,90vw)] flex-col gap-3">
        <div className="text-xs font-medium text-muted-foreground">The source changed since this was translated</div>
        <p data-diff lang="en" className="text-sm leading-relaxed whitespace-pre-wrap">
          <DiffWords before={before} after={after} />
        </p>
        <Button size="sm" className="self-end" onClick={() => void seen()}>Seen</Button>
      </PopoverContent>
    </Popover>
  )
}
