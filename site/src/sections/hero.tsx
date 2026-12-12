import { Reveal, RevealItem } from "@site/components/motion"
import { COLUMN } from "@site/components/section"
import { Shaded } from "@site/components/tint"
import { Video } from "@site/components/video"

// TODO: the demo video (docs/demo.md §3), and a still of it to show before it plays
const DEMO: { src?: string; poster?: string } = {}

/** The first screen: what fitz is, in a line and a sentence, and the whole demo. */
export function Hero() {
  return (
    <section aria-labelledby="hero-title" className="pt-16 pb-24 md:pt-28 md:pb-32">
      <Reveal className={COLUMN}>
        <RevealItem>
          <h1 id="hero-title" className="max-w-4xl text-5xl leading-[1.05] font-semibold tracking-tight text-balance md:text-7xl">
            A translator's desk for a whole book.
          </h1>
        </RevealItem>
        <RevealItem>
          <p className="mt-6 max-w-2xl text-lg text-pretty text-muted-foreground md:mt-8 md:text-xl">
            fitz keeps the source, the translation, <Shaded as="note">the notes</Shaded> and{" "}
            <Shaded as="memo">the reasons</Shaded> in one place, with an AI that asks before it writes.
          </p>
        </RevealItem>
        <RevealItem className="mt-12 md:mt-16">
          <Video
            src={DEMO.src}
            poster={DEMO.poster}
            withSound
            label="The demo: one paragraph of a book followed from an empty translation to the reasons behind it — a little over a minute, without narration."
          />
        </RevealItem>
      </Reveal>
    </section>
  )
}
