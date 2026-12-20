import { ArrowUp02Icon, StopIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import type { ReactNode, Ref } from "react"

import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupTextarea } from "@/components/ui/input-group"

/** The place to write to Claude, as shadcn's prompt input is: one field, and under the words one row of what goes with
 *  them — on the left what they are sent to (`leading`: the model and effort), on the right how much is used (`usage`)
 *  and, last, Send, or Stop while Claude works. No attachments: the book's PDF and pages never go to Claude. Enter sends;
 *  Shift+Enter is a new line; while a syllable is being composed, Enter is the input method's. */
export function PromptInput({
  value,
  onChange,
  onSubmit,
  onStop,
  working,
  disabled = false,
  leading,
  usage,
  inputRef,
  placeholder = "Message Claude",
}: {
  value: string
  onChange: (value: string) => void
  onSubmit: () => void
  onStop: () => void
  working: boolean
  disabled?: boolean
  leading?: ReactNode
  usage?: ReactNode
  inputRef?: Ref<HTMLTextAreaElement>
  /** What the empty place to write says, and its name (the product's video calls the assistant by its role). */
  placeholder?: string
}) {
  return (
    // no ring as it is written in: the place to write is plainly where the keys go
    <InputGroup data-disabled={disabled || undefined} className="has-[[data-slot=input-group-control]:focus-visible]:border-transparent has-[[data-slot=input-group-control]:focus-visible]:ring-0">
      <InputGroupTextarea
        ref={inputRef}
        disabled={disabled}
        aria-label={placeholder}
        placeholder={placeholder}
        rows={2}
        // its words start where the row's first button's do: the row's inset (px-2), that button's border (1px) and its
        // own padding (px-2) — 17px, measured in the gallery
        className="max-h-40 min-h-0 px-4.25 pt-3 pb-1"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
          event.preventDefault()
          onSubmit()
        }}
      />
      {/* one row: what the words go to on the left, flush with them; how much is used and Send on the right */}
      <InputGroupAddon align="block-end" className="justify-between gap-2 px-2 pb-2">
        <div className="flex min-w-0 items-center gap-1">{leading}</div>
        <div className="flex shrink-0 items-center gap-1">
          {usage}
          {/* two buttons, not one changing colour: each its own element (key), so Send does not fade into Stop */}
          {working ? (
            <InputGroupButton key="stop" size="icon-sm" variant="outline" className="rounded-full" aria-label="Stop" onClick={onStop}>
              <HugeiconsIcon icon={StopIcon} strokeWidth={2} />
            </InputGroupButton>
          ) : (
            <InputGroupButton key="send" size="icon-sm" variant="default" className="rounded-full" aria-label="Send" disabled={!value.trim() || disabled} onClick={onSubmit}>
              <HugeiconsIcon icon={ArrowUp02Icon} strokeWidth={2} />
            </InputGroupButton>
          )}
        </div>
      </InputGroupAddon>
    </InputGroup>
  )
}
