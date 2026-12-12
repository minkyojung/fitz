import type { ReactNode } from "react"

import { Reveal, RevealItem } from "@site/components/motion"

/** The sections under the first screen, in the page's order (docs/demo.md §4): each one's anchor, and the word the
 *  header links it by and it stands under. */
export const SECTIONS = {
  "start-to-finish": "Start to finish",
  features: "Features",
  understanding: "Understanding",
  data: "Data",
  next: "Next",
} as const

export type SectionId = keyof typeof SECTIONS

/** The page's width, and its room at the sides. */
export const COLUMN = "mx-auto w-full max-w-6xl px-6 md:px-10"

/** A section of the page: its label, its headline and what it says first, arriving in turn, then what it holds. */
export function Section({ id, title, lead, children }: {
  id: SectionId
  title: string
  lead?: ReactNode
  children: ReactNode
}) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="scroll-mt-14 border-t py-24 md:py-32">
      <Reveal className={COLUMN}>
        <RevealItem>
          <p className="text-sm font-medium text-muted-foreground">{SECTIONS[id]}</p>
        </RevealItem>
        <RevealItem>
          <h2 id={`${id}-title`} className="mt-3 max-w-3xl text-4xl font-semibold tracking-tight text-balance md:text-5xl">
            {title}
          </h2>
        </RevealItem>
        {lead && (
          <RevealItem>
            <p className="mt-5 max-w-2xl text-lg text-pretty text-muted-foreground md:text-xl">{lead}</p>
          </RevealItem>
        )}
        <div className="mt-12 md:mt-16">{children}</div>
      </Reveal>
    </section>
  )
}
