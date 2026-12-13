import { DraftingCompassIcon, Tick02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import type { ReactNode } from "react"
import { cn } from "cn"

import { Badge } from "@/components/ui/badge"
import { CountUp, Reveal, RevealItem } from "@site/components/motion"
import { Section } from "@site/components/section"
import { Shaded, TINT } from "@site/components/tint"
import { stats } from "@site/stats"

type Status = "recorded" | "designed"

/** The kinds of training data a paragraph's history makes (docs/demo.md §4, section 5), each said as it stands: what
 *  the app keeps as the translator works, or what is designed and not built yet (§5: only what exists is said to). */
const KINDS: { name: string; body: string; status: Status }[] = [
  // every write is kept with who made it, the translator or Claude (ops.actor), and every saved translation
  // (segment_version)
  { name: "Post-edit pairs", body: "The AI's draft of a paragraph, and the translator's correction of it.", status: "recorded" },
  // nothing keeps two versions of a passage side by side with the one chosen
  { name: "Preference pairs", body: "Two versions of the same passage, and the one the translator chose.", status: "designed" },
  // an allowed write is kept in ops with its tool call; a declined one is not kept in the book — only the conversation
  // Claude Code itself keeps has it
  { name: "Accept/decline signals", body: "Each change the agent asked to make, and whether it was allowed.", status: "designed" },
  // memos: their kind, Todo or Done, and their words (docs/understanding.md §2.2)
  { name: "Decisions with reasons", body: "What was ambiguous or disputed, what was decided, and why.", status: "recorded" },
]

const countedOn = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
  new Date(stats.countedOn)
)

/** Two badges that differ by more than their words: filled and ticked, or dashed and drawn. */
function StatusBadge({ status }: { status: Status }) {
  return status === "recorded" ? (
    <Badge>
      <HugeiconsIcon icon={Tick02Icon} strokeWidth={2} data-icon="inline-start" />
      Recorded today
    </Badge>
  ) : (
    <Badge variant="outline" className="border-dashed border-foreground/30 text-muted-foreground">
      <HugeiconsIcon icon={DraftingCompassIcon} strokeWidth={2} data-icon="inline-start" />
      Designed, not built yet
    </Badge>
  )
}

/** A layer of the paragraph: what it is, whose, and its words in the book's type. */
function Layer({ name, by, dot, children }: { name: string; by: ReactNode; dot?: string; children: ReactNode }) {
  return (
    <li className="group/layer relative pb-8 pl-8 last:pb-0">
      <span aria-hidden className="absolute top-5 bottom-1 left-1.5 w-px -translate-x-1/2 bg-border group-last/layer:hidden" />
      <span aria-hidden className={cn("absolute top-1.5 left-0 size-3 rounded-full border border-foreground/30", dot ?? "bg-background")} />
      <RevealItem>
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <span className="font-medium">{name}</span>
          <span className="text-muted-foreground">{by}</span>
        </p>
        <p lang="en" className="reading mt-2">
          {children}
        </p>
      </RevealItem>
    </li>
  )
}

export function Data() {
  return (
    <Section
      id="data"
      title="Every edit is a lesson."
      lead="A finished translation shows the result. fitz keeps the path: the draft, the correction, and why."
    >
      <RevealItem>
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-3xl border bg-border lg:grid-cols-4">
          {stats.counts.map((count, i) => (
            <div key={count.label} className="flex flex-col-reverse justify-end gap-2 bg-background p-6 md:p-8">
              <dt className="text-sm text-muted-foreground">{count.label}</dt>
              <dd className="text-4xl font-semibold tracking-tight tabular-nums md:text-5xl">
                <CountUp value={count.value} delay={0.3 + i * 0.12} />
              </dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 text-sm text-muted-foreground">
          <span>
            Counted on <time dateTime={stats.countedOn}>{countedOn}</time>, on the book in translation: numbers only, none
            of its words.
          </span>
          {stats.placeholder && (
            <Badge variant="outline" className="border-dashed border-foreground/30">
              Placeholder numbers
            </Badge>
          )}
        </p>
      </RevealItem>

      <div className="mt-20 grid gap-16 lg:grid-cols-2 lg:gap-20">
        <Reveal stagger={0.18} amount={0.4}>
          <RevealItem>
            <h3 className="text-xl font-semibold tracking-tight">One paragraph, three layers</h3>
          </RevealItem>
          <ol className="mt-8">
            <Layer name="AI draft" by="by the agent">
              The paragraph as the agent first drafted it.
            </Layer>
            <Layer name="The correction" by="by the translator">
              The paragraph as the translator <Shaded as="memo">corrected it</Shaded>.
            </Layer>
            <Layer name="The reason" by="a memo on the corrected words · Wording · Done" dot={TINT.memo}>
              Why it was changed: what was in doubt, and what was decided.
            </Layer>
          </ol>
          <RevealItem>
            <p className="mt-6 text-xs text-muted-foreground">Placeholder text: the demo book's paragraph goes here.</p>
          </RevealItem>
        </Reveal>

        <Reveal stagger={0.1} amount={0.3}>
          <RevealItem>
            <h3 className="text-xl font-semibold tracking-tight">The training data it makes</h3>
            <p className="mt-3 text-pretty text-muted-foreground">
              The records are kept as the translator works. Turning them into training data is designed, not built yet.
            </p>
          </RevealItem>
          <ul className="mt-6 divide-y border-y">
            {KINDS.map((kind) => (
              <li key={kind.name}>
                <RevealItem className="flex flex-col gap-3 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
                  <div>
                    <p className="font-medium">{kind.name}</p>
                    <p className="mt-1 text-sm text-pretty text-muted-foreground">{kind.body}</p>
                  </div>
                  <StatusBadge status={kind.status} />
                </RevealItem>
              </li>
            ))}
          </ul>
          <RevealItem>
            <p className="mt-6 text-sm text-pretty text-muted-foreground">
              <span className="font-medium text-foreground">Rights.</span> Only data the translator and the rights holder
              agree to; collected on the device; exported by choice.
            </p>
          </RevealItem>
        </Reveal>
      </div>
    </Section>
  )
}
