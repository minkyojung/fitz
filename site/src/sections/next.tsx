import { RevealItem } from "@site/components/motion"
import { Section } from "@site/components/section"

/** What comes next (docs/demo.md §4, section 6). */
const NEXT = [
  "Word export with notes and editor comments",
  "A wiki of the book that the agent researches and the translator approves",
  "A model that runs on the desk",
]

export function Next() {
  return (
    <Section id="next" title="Next.">
      <ol className="grid gap-px overflow-hidden rounded-3xl border bg-border md:grid-cols-3">
        {NEXT.map((item, i) => (
          <li key={item} className="bg-background">
            <RevealItem className="flex h-full flex-col gap-10 p-6 md:p-8">
              <span aria-hidden className="text-sm text-muted-foreground tabular-nums">
                {String(i + 1).padStart(2, "0")}
              </span>
              <p className="text-xl font-medium tracking-tight text-balance md:text-2xl">{item}</p>
            </RevealItem>
          </li>
        ))}
      </ol>
    </Section>
  )
}
