import { Header } from "@site/components/header"
import { Data } from "@site/sections/data"
import { Features } from "@site/sections/features"
import { Footer, type Contact } from "@site/sections/footer"
import { Hero } from "@site/sections/hero"
import { Next } from "@site/sections/next"
import { StartToFinish } from "@site/sections/start-to-finish"
import { Understanding } from "@site/sections/understanding"

// TODO: how to reach the maker, once chosen (docs/demo.md §6)
const CONTACT: Contact | null = null

/** The one page, top to bottom as docs/demo.md §4 has it. */
export function Page() {
  return (
    <>
      <a
        href="#main"
        className="fixed top-2 left-2 z-50 -translate-y-16 rounded-full bg-primary px-4 py-2 text-sm font-medium text-primary-foreground focus-visible:translate-y-0"
      >
        Skip to the page
      </a>
      <Header />
      <main id="main">
        <Hero />
        <StartToFinish />
        <Features />
        <Understanding />
        <Data />
        <Next />
      </main>
      <Footer contact={CONTACT} />
    </>
  )
}
