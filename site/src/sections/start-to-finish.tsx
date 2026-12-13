import { useState } from "react"

import { Tabs, TabsContent, TabsList, TabsTrigger } from "@site/components/ui/tabs"
import { CrossFade, RevealItem } from "@site/components/motion"
import { Section } from "@site/components/section"
import { Video } from "@site/components/video"

/** A step of the paragraph's: its tab, its two lines, and its clip — what the clip shows, and the file. */
type Step = { id: string; name: string; title: string; body: string; clip: string; src?: string }

// TODO: each clip's file, in its src
/** The paragraph's four steps: the video's scenes 2–5 (docs/demo.md §3). */
const STEPS: Step[] = [
  {
    id: "translate",
    name: "Translate",
    title: "Translate in place. Nothing moves.",
    body: "The source and its translation stand side by side, a paragraph at a time, and the glossary underlines its terms in the source.",
    clip: "Clip: an empty paragraph translated where it stands, a term from the glossary written as it is agreed.",
  },
  {
    id: "ask",
    name: "Ask",
    title: "An AI that asks before it writes.",
    body: "Ask the agent in the panel beside the book. A change it wants to make comes as a card — before and after — to allow or decline; undo takes it back.",
    clip: "Clip: the agent asked in the panel, its change shown as a card, allowed, then undone.",
  },
  {
    id: "annotate",
    name: "Annotate",
    title: "Every note, where the author put it.",
    body: "The author's notes are shaded and numbered in the source. Choose the same words in the translation and place the note there.",
    clip: "Clip: a note's words shaded in the source, then placed on the words that mean them in the translation.",
  },
  {
    id: "decide",
    name: "Decide",
    title: "Keep the reasons, not just the result.",
    body: "A memo on the words in doubt says what it is about — Meaning, Fact or Wording — and whether it is for the editor or for you. Done when it is decided.",
    clip: "Clip: an ambiguous phrase chosen, a memo written on it, and checked Done.",
  },
]

export function StartToFinish() {
  const [step, setStep] = useState(STEPS[0].id)
  const shown = STEPS.find((s) => s.id === step) ?? STEPS[0]
  return (
    <Section id="start-to-finish" title="One paragraph, start to finish.">
      <RevealItem>
        <Tabs value={step} onValueChange={setStep} className="gap-8 md:gap-10">
          <TabsList aria-label="The steps" className="w-full sm:w-fit">
            {STEPS.map((s) => (
              <TabsTrigger key={s.id} value={s.id} className="sm:px-5">
                {s.name}
              </TabsTrigger>
            ))}
          </TabsList>
          <div className="grid gap-8 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] lg:items-end lg:gap-12">
            <CrossFade id={shown.id}>
              <Video src={shown.src} label={shown.clip} />
            </CrossFade>
            <div>
              {STEPS.map((s) => (
                <TabsContent key={s.id} value={s.id} className="rounded-xl">
                  <h3 className="text-2xl font-semibold tracking-tight text-balance">{s.title}</h3>
                  <p className="mt-3 text-base text-pretty text-muted-foreground">{s.body}</p>
                </TabsContent>
              ))}
            </div>
          </div>
        </Tabs>
      </RevealItem>
    </Section>
  )
}
