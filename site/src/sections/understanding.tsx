import { ArrowRight01Icon, BubbleChatIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { Fragment } from "react"
import { cn } from "cn"

import { Reveal, RevealItem } from "@site/components/motion"
import { Section } from "@site/components/section"
import { TINT, type Tint } from "@site/components/tint"

/** Something a layer holds: whether the app has it today (docs/understanding.md §1, §5), and the colour it has there. */
type Part = { name: string; built: boolean; tint?: Tint }

/** A layer of the understanding (docs/understanding.md §2): what it holds, a row each — a flow's with arrows. */
type Layer = { name: string; rows: { label?: string; flow?: boolean; parts: Part[] }[]; aside?: string }

/** From the bottom up, as they are built: each uses only the ones under it. */
const LAYERS: Layer[] = [
  {
    name: "The text and its anchors",
    rows: [
      {
        parts: [
          { name: "Chapters", built: true },
          { name: "Paragraphs", built: true },
          { name: "Source and translation", built: true },
          { name: "Anchors to the words", built: true },
          { name: "Every change kept, and undone", built: true },
        ],
      },
    ],
  },
  {
    name: "What is said of it",
    rows: [
      {
        parts: [
          { name: "Notes, for the reader", built: true, tint: "note" },
          { name: "Memos, for the editor or the translator", built: true, tint: "memo" },
          { name: "The wiki: entries, facts, evidence", built: false },
          { name: "Open questions", built: false },
        ],
      },
    ],
  },
  {
    name: "How it grows",
    rows: [
      {
        flow: true,
        parts: [
          { name: "Question", built: false },
          { name: "Research", built: false },
          { name: "Accept", built: false },
          { name: "Explain", built: false },
        ],
      },
    ],
    aside: "The agent proposes here, never writes directly.",
  },
  {
    name: "What you see and export",
    rows: [
      {
        label: "See",
        parts: [
          { name: "The translation screen", built: true },
          { name: "Beside the paragraph", built: false },
          { name: "The wiki", built: false },
          { name: "Before you start a chapter", built: false },
        ],
      },
      {
        label: "Export",
        parts: [
          { name: "Footnotes in Word", built: false },
          { name: "Comments in Word", built: false },
          { name: "Appendix", built: false },
        ],
      },
    ],
  },
]

/** A part's edge: solid for what the app has, dashed for what is designed and not built; and its colour, if it has one. */
const edge = (part: Pick<Part, "built" | "tint">) =>
  cn(
    "rounded-full border",
    part.built ? "border-foreground/25" : "border-dashed border-foreground/30 text-muted-foreground",
    part.tint ? [TINT[part.tint], "text-foreground"] : "bg-background"
  )

function PartChip({ part }: { part: Part }) {
  return (
    <span className={cn(edge(part), "inline-flex min-h-8 items-center px-3 py-1 text-sm")}>
      {part.name}
      {!part.built && <span className="sr-only"> (designed, not built yet)</span>}
    </span>
  )
}

export function Understanding() {
  return (
    <Section id="understanding" title="Understanding is a layer, not a feature.">
      <Reveal stagger={0.22} amount={0.3}>
        <ol aria-label="The four layers, from the bottom up" className="flex flex-col-reverse gap-3">
          {LAYERS.map((layer, i) => (
            <li key={layer.name}>
              <RevealItem className="grid gap-4 rounded-3xl border bg-card p-5 md:grid-cols-[15rem_minmax(0,1fr)] md:gap-8 md:p-7">
                <div className="flex items-baseline gap-3 md:flex-col md:gap-1">
                  <span className="text-sm text-muted-foreground tabular-nums">{i + 1}</span>
                  <h3 className="text-lg font-semibold tracking-tight">{layer.name}</h3>
                </div>
                <div className="flex flex-col gap-3">
                  {layer.rows.map((row, r) => {
                    const List = row.flow ? "ol" : "ul"
                    return (
                      <div key={r} className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-4">
                        {row.label && <span className="pt-1.5 text-xs font-medium text-muted-foreground sm:w-14">{row.label}</span>}
                        <List className="flex flex-wrap items-center gap-2">
                          {row.parts.map((part, p) => (
                            <Fragment key={part.name}>
                              {row.flow && p > 0 && (
                                <li aria-hidden className="text-muted-foreground">
                                  <HugeiconsIcon icon={ArrowRight01Icon} strokeWidth={2} className="size-4" />
                                </li>
                              )}
                              <li>
                                <PartChip part={part} />
                              </li>
                            </Fragment>
                          ))}
                        </List>
                      </div>
                    )
                  })}
                  {layer.aside && (
                    <p className="flex items-center gap-2 text-sm text-muted-foreground">
                      <HugeiconsIcon icon={BubbleChatIcon} strokeWidth={2} className="size-4 shrink-0" />
                      {layer.aside}
                    </p>
                  )}
                </div>
              </RevealItem>
            </li>
          ))}
        </ol>
        <RevealItem className="mt-6 flex flex-col gap-3 text-sm text-muted-foreground md:flex-row md:items-center md:justify-between">
          <p>Built from the bottom up: each layer uses only the ones beneath it.</p>
          <div aria-hidden className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <span className="flex items-center gap-2">
              <span className={cn(edge({ built: true }), "h-4 w-7")} /> In the app today
            </span>
            <span className="flex items-center gap-2">
              <span className={cn(edge({ built: false }), "h-4 w-7")} /> Designed, not built yet
            </span>
          </div>
        </RevealItem>
      </Reveal>
    </Section>
  )
}
