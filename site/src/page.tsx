import { ArrowDown01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import type { ReactNode } from "react"

import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"
import { COUNTED_ON, COUNTS } from "@site/stats"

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

/** A step of the work, as a line that opens: under it what it means, in a few lines, and a clip of it. */
function Step({ name, line, open = false, clip, children }: { name: string; line: string; open?: boolean; clip: { name: string; what: string }; children: ReactNode }) {
  return (
    <Collapsible defaultOpen={open} className="group/step">
      <CollapsibleTrigger className="flex w-full cursor-pointer items-baseline gap-3.5 py-1.5 text-left outline-none focus-visible:underline">
        <span aria-hidden className="size-1 shrink-0 -translate-y-[0.2em] rounded-full bg-faint" />
        <span className="min-w-0 flex-1">
          <B>{name}</B>, {line}
        </span>
        <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={2} className="size-4 shrink-0 translate-y-0.5 text-faint group-data-open/step:rotate-180" />
      </CollapsibleTrigger>
      <CollapsibleContent className="pt-2 pb-6 pl-[1.125rem]">
        <ul className="mb-5 flex flex-col gap-2">{children}</ul>
        <Clip {...clip} />
      </CollapsibleContent>
    </Collapsible>
  )
}
/** A line under a step: a hollow dot, as what is under something is marked. */
const Sub = ({ children }: { children: ReactNode }) => (
  <li className="flex gap-3.5">
    <span aria-hidden className="mt-[0.6em] size-1.5 shrink-0 rounded-full border border-faint" />
    <span>{children}</span>
  </li>
)

/** Rows of two: what is quiet on the left (a year, a count), what it is of on the right. */
function Rows({ children }: { children: ReactNode }) {
  return <dl className="grid grid-cols-[5.5rem_1fr] gap-x-4 gap-y-2.5">{children}</dl>
}
const Row = ({ left, children }: { left: ReactNode; children: ReactNode }) => (
  <>
    <dt className="text-faint tabular-nums">{left}</dt>
    <dd>{children}</dd>
  </>
)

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
          <Dot>A book, <B>source and translation side by side</B>, a paragraph at a time.</Dot>
          <Dot>An <B>agent</B> that reads the chapters, the glossary and the notes — and proposes; the translator decides.</Dot>
          <Dot>The author’s <B>notes</B>, the <B>glossary</B> and the <B>reasons</B> behind each choice stay attached to the words.</Dot>
          <Dot>The manuscript never leaves the desk: the PDF and its pages go to no model, and what does go is logged.</Dot>
          <Dot accent>Built by a translator, while translating a book.</Dot>
        </Dots>
      </Section>

      <Section title="How it works">
        <div className="flex flex-col">
          <Step open name="Translate" line="in place" clip={{ name: "translate", what: "An empty paragraph translated where it stands" }}>
            <Sub>The translation is written where it is read: opening it to edit moves no line.</Sub>
            <Sub>The glossary underlines its terms in the source, and says where the translation missed one.</Sub>
          </Step>
          <Step name="Ask" line="and the agent asks back" clip={{ name: "ask", what: "The agent asked about a sentence, its change shown as a card, allowed" }}>
            <Sub>The agent knows the whole book, as text: its chapters, its glossary, its notes.</Sub>
            <Sub>A change it wants to make comes as a card — before and after — to allow or decline.</Sub>
            <Sub>Undo takes it back, as it takes back anything.</Sub>
          </Step>
          <Step name="Annotate" line="where the author put it" clip={{ name: "annotate", what: "An author's note placed at the words of the translation that match the source's" }}>
            <Sub>Each of the author’s notes is shown on the words of the source it is on.</Sub>
            <Sub>Choose the words that say the same in the translation, and the note is placed there.</Sub>
          </Step>
          <Step name="Decide" line="and keep the reason" clip={{ name: "decide", what: "A memo written on words chosen, then listed under the paragraph" }}>
            <Sub>What was ambiguous, disputed or deliberately changed is written down on the words, as a memo.</Sub>
            <Sub>Each is about the meaning, a fact, or the wording; done or not; for the editor, or for the translator alone.</Sub>
          </Step>
        </div>
      </Section>

      <Section title="Every edit is a lesson">
        <p className="mb-6">A finished translation shows the result. fitz keeps the path: <B>the draft, the correction, and why</B>.</p>
        <Rows>
          {COUNTS.map(({ value, what }) => (
            <Row key={what} left={value.toLocaleString("en-US")}>{what}</Row>
          ))}
        </Rows>
        <p className="mt-4 text-sm text-faint">Counted on {COUNTED_ON}, in the book being translated: numbers only, none of its words.</p>
        <div className="mt-8">
          <Dots>
            <Dot><B>Recorded today</B>: every change with who made it and what it replaced; every memo with its reason.</Dot>
            <Dot><B>Designed, not built yet</B>: turning these into training data — post-edit pairs, preferences, decisions with reasons — for a model that learns how one translator edits.</Dot>
            <Dot>Only with the agreement of the translator and the rights holder; kept on the device; exported by choice.</Dot>
          </Dots>
        </div>
      </Section>

      <Section title="Next">
        <Dots>
          <Dot>Export to Word, with the notes as notes and the memos as comments for the editor.</Dot>
          <Dot>A wiki of the book that the agent researches and the translator approves.</Dot>
          <Dot>A model that runs on the desk.</Dot>
        </Dots>
      </Section>
    </main>
  )
}
