import { ArrowDown01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import type { ReactNode } from "react"

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"

/** A word the line is about: the type's own colour, where the rest is quiet. */
const B = ({ children }: { children: ReactNode }) => <span className="text-strong">{children}</span>

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-16">
      <h2 className="mb-5 font-medium text-strong">{title}</h2>
      {children}
    </section>
  )
}

/** A list as the page has them: a small dot before each line (`accent`: the one that is the point). */
function Dots({ children }: { children: ReactNode }) {
  return <ul className="flex flex-col gap-2.5">{children}</ul>
}
function Dot({ accent = false, children }: { accent?: boolean; children: ReactNode }) {
  return (
    <li className="flex gap-3.5">
      <span aria-hidden className={`mt-[0.65em] size-1 shrink-0 rounded-full ${accent ? "bg-accent" : "bg-faint"}`} />
      <span>{children}</span>
    </li>
  )
}

/** A clip of the real app doing what the line says (scripts/site-clips.ts films them, on the demo book): silent,
 *  looping, loaded and played only once its line is open — its first frame stands until then. */
function Clip({ name, what }: { name: string; what: string }) {
  return (
    <video
      className="aspect-[16/10] w-full rounded-lg border border-line bg-white"
      src={`/clips/${name}.mp4`}
      poster={`/clips/${name}.jpg`}
      preload="none"
      muted
      loop
      autoPlay
      playsInline
      aria-label={what}
    />
  )
}

/** A step of the work, as a line that opens: what it is, in one sentence; under it, only the clip of it. */
function Step({ name, line, open = false, clip }: { name: string; line: string; open?: boolean; clip: string }) {
  return (
    <Collapsible defaultOpen={open} className="group/step">
      <CollapsibleTrigger className="flex w-full cursor-pointer items-baseline gap-3.5 py-1.5 text-left outline-none focus-visible:underline">
        <span aria-hidden className="size-1 shrink-0 -translate-y-[0.2em] rounded-full bg-faint" />
        <span className="min-w-0 flex-1">
          <B>{name}</B>. {line}
        </span>
        <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={2} className="size-4 shrink-0 translate-y-0.5 text-faint group-data-open/step:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-2 pb-6 pl-[1.125rem]">
        <Clip name={clip} what={`${name}. ${line}`} />
      </CollapsibleContent>
    </Collapsible>
  )
}

/** How edits become a model, as a table: the step, what it does, and whether it is there now or comes next. */
const LOOP: { step: string; what: string; now: boolean }[] = [
  { step: "Record", what: "Every edit, and who made it", now: true },
  { step: "Split", what: "Train, validation and test, by chapter", now: false },
  { step: "Train", what: "Fine-tune a local model, in the app", now: false },
  { step: "Evaluate", what: "Score it on held-out chapters", now: false },
]
function Loop() {
  return (
    <table className="w-full border-collapse text-left">
      <thead>
        <tr className="border-b border-line text-sm text-faint">
          <th scope="col" className="w-28 py-2 font-normal">Step</th>
          <th scope="col" className="py-2 font-normal">What it does</th>
          <th scope="col" className="w-16 py-2 text-right font-normal">Status</th>
        </tr>
      </thead>
      <tbody>
        {LOOP.map(({ step, what, now }) => (
          <tr key={step} className="border-b border-line">
            <th scope="row" className="py-2.5 font-normal text-strong">{step}</th>
            <td className="py-2.5">{what}</td>
            <td className={`py-2.5 text-right text-sm ${now ? "text-accent" : "text-faint"}`}>{now ? "Now" : "Next"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  )
}

export function Page() {
  return (
    <main className="mx-auto max-w-[40rem] px-6 pt-20 pb-28 text-[1.0625rem]/[1.6]">
      <header className="flex items-baseline justify-between">
        <h1 className="text-xl font-medium tracking-tight text-strong">fitz</h1>
        <span className="text-sm text-faint">A Mac app, in the making</span>
      </header>
      <p className="mt-10 text-[1.75rem]/[1.25] font-medium tracking-tight text-balance text-strong">A translator’s desk for a whole book, with an agent that asks before it writes.</p>

      <Section title="What it is">
        <Dots>
          <Dot>Source and translation, <B>side by side</B>.</Dot>
          <Dot>An agent that <B>asks before it writes</B>.</Dot>
          <Dot>Notes, glossary and reasons <B>stay with the text</B>.</Dot>
          <Dot>The PDF <B>never leaves your Mac</B>.</Dot>
          <Dot accent>Built by a translator, mid-book.</Dot>
        </Dots>
      </Section>

      <Section title="How it works">
        <div className="flex flex-col">
          <Step open name="Translate" line="Write the translation right where you read it." clip="translate" />
          <Step name="Ask" line="The agent proposes a change; you allow it or not." clip="ask" />
          <Step name="Annotate" line="Put each of the author’s notes on the matching words." clip="annotate" />
          <Step name="Decide" line="Leave a memo on anything you had to decide." clip="decide" />
        </div>
      </Section>

      <Section title="From edits to a model">
        <p className="mb-5">Your edits become training data for a local model.</p>
        <Loop />
      </Section>

      <Section title="Also next">
        <Dots>
          <Dot>Export to Word, notes and comments included.</Dot>
          <Dot>A wiki of the book.</Dot>
        </Dots>
      </Section>
    </main>
  )
}
