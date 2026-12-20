import { Idea01Icon, TextAlignLeftIcon, TextFontIcon, TranslateIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { Button } from "@/components/ui/button"
import { Empty, EmptyContent } from "@/components/ui/empty"

/** What a conversation might begin with: said as the translator would say it to Claude. "This paragraph" is whichever
 *  they are in as they send it — where they are goes with each message — so nothing here is out of date. */
export const STARTERS = [
  // translating and the glossary by the sidebar's own marks for them
  { label: "Translate this paragraph", text: "이 단락을 번역해 줘.", icon: TranslateIcon },
  { label: "Check it against the glossary", text: "이 단락의 번역이 용어집과 맞는지 확인해 줘.", icon: TextFontIcon },
  { label: "Point out what is hard to translate", text: "이 단락에서 번역하기 까다로운 표현을 짚어 줘.", icon: Idea01Icon },
  { label: "Summarize this chapter", text: "이 장을 한 문단으로 요약해 줘.", icon: TextAlignLeftIcon },
] as const

/** A conversation nothing has been said in: a few ways to begin, and nothing more — shadcn's empty state with its
 *  content alone, each a secondary button (a ground, no border) with its mark before its words, quiet until it is
 *  pointed at. A way to begin is put in the place to write, not sent: it can be changed first. */
export function ConversationStart({ onStart }: { onStart: (text: string) => void }) {
  return (
    <Empty className="p-0" data-conversation-start>
      <EmptyContent className="flex-row flex-wrap justify-center gap-2">
        {STARTERS.map((starter) => (
          <Button key={starter.label} variant="secondary" size="sm" className="gap-1.5 rounded-full font-normal text-muted-foreground hover:text-foreground" onClick={() => onStart(starter.text)}>
            <HugeiconsIcon icon={starter.icon} strokeWidth={2} data-icon="inline-start" />
            {starter.label}
          </Button>
        ))}
      </EmptyContent>
    </Empty>
  )
}
