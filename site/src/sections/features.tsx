import { Book02Icon, BubbleChatIcon, CommentAdd01Icon, PinIcon, SquareLock02Icon, TextFontIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon, type IconSvgElement } from "@hugeicons/react"
import { cn } from "cn"

import { Card, CardDescription, CardHeader, CardTitle } from "@site/components/ui/card"
import { RevealItem } from "@site/components/motion"
import { Section } from "@site/components/section"
import { TINT, type Tint } from "@site/components/tint"

/** What fitz does for a whole book (docs/demo.md §4, section 3), each with the icon the app gives it where it has one:
 *  the book, the chat, the glossary, placing a note, adding a memo. Notes and memos keep their colours. */
const FEATURES: { title: string; body: string; icon: IconSvgElement; tint?: Tint }[] = [
  { title: "Knows the whole book", body: "The agent reads the chapters, the glossary and the notes — as text.", icon: Book02Icon },
  { title: "Asks before it writes", body: "Every change is a card: before, after, allow or decline; undo takes it back.", icon: BubbleChatIcon },
  { title: "One name, one spelling", body: "A glossary that marks every term and tells you where the translation missed it.", icon: TextFontIcon },
  { title: "Notes that stay attached", body: "The author's notes anchored to the words, in the source and in the translation.", icon: PinIcon, tint: "note" },
  { title: "Reasons on the record", body: "Memos for what was ambiguous, disputed, or decided — for the editor, or for you.", icon: CommentAdd01Icon, tint: "memo" },
  { title: "The manuscript stays home", body: "The PDF and its pages never go to a model; what does go is logged.", icon: SquareLock02Icon },
]

export function Features() {
  return (
    <Section id="features" title="Built for the book, not the sentence.">
      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-5">
        {FEATURES.map((f) => (
          <li key={f.title}>
            <RevealItem className="h-full">
              <Card className="h-full">
                <CardHeader className="gap-3">
                  <span aria-hidden className={cn("mb-3 flex size-10 items-center justify-center rounded-2xl", f.tint ? TINT[f.tint] : "bg-muted")}>
                    <HugeiconsIcon icon={f.icon} strokeWidth={2} className="size-5" />
                  </span>
                  <CardTitle>
                    <h3 className="text-lg font-semibold tracking-tight">{f.title}</h3>
                  </CardTitle>
                  <CardDescription className="text-base text-pretty">{f.body}</CardDescription>
                </CardHeader>
              </Card>
            </RevealItem>
          </li>
        ))}
      </ul>
    </Section>
  )
}
