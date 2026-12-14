import { useState } from "react"
import { toast } from "sonner"

import { Toaster } from "@/components/ui/sonner"
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import type { InboxItem, Wiki } from "@/components/wiki/types"

import { AppMock } from "./app-mock"
import { trialWiki } from "./from-trial"
import { SAMPLE } from "./sample"

// The wiki's screens in the app's own frame, to be looked at and chosen before they are built in:
// `pnpm --dir app dev`, then /wiki-gallery.html. Nothing here talks to a server; Accept and Dismiss change only this page.
const TRIAL = trialWiki()

export function WikiGallery() {
  const [which, setWhich] = useState<"sample" | "trial">(TRIAL ? "trial" : "sample")
  return (
    <div className="flex min-h-svh flex-col gap-4 p-6">
      <header className="flex flex-wrap items-center gap-4">
        <h1 className="text-xl font-medium">Wiki — gallery</h1>
        <Tabs value={which} onValueChange={(value) => setWhich(value as "sample" | "trial")}>
          <TabsList>
            <TabsTrigger value="trial" disabled={!TRIAL}>Chapter 6 (on this machine)</TabsTrigger>
            <TabsTrigger value="sample">Invented sample</TabsTrigger>
          </TabsList>
        </Tabs>
        <p className="text-sm text-muted-foreground">
          One layer at a time. In the chapter, click a paragraph: the Wiki panel shows who it names. On a page, Connected leads on to the next
          page, and a fact opens on where it is said; Back retraces the way. The sidebar's Wiki is the whole book, the main ones of each kind first.
        </p>
      </header>
      {/* a key per data, so that each starts as it was */}
      <Screens key={which} start={which === "trial" ? TRIAL! : SAMPLE} />
      <Toaster />
    </div>
  )
}

function Screens({ start }: { start: Wiki }) {
  const [wiki, setWiki] = useState(start)
  // an accepted new fact joins the facts; undo puts the item back and takes that fact out again
  const take = (item: InboxItem, accepted: boolean) => {
    const added = accepted && item.kind === "fact" ? item.fact.id : null
    setWiki((w) => ({ ...w, inbox: w.inbox.filter((i) => i.id !== item.id), facts: item.kind === "fact" && accepted ? [...w.facts, item.fact] : w.facts }))
    const undo = () => setWiki((w) => ({ ...w, inbox: [item, ...w.inbox], facts: w.facts.filter((f) => f.id !== added) }))
    toast(accepted ? "Added to the wiki" : "Discarded", { action: { label: "Undo", onClick: undo } })
  }
  return <AppMock wiki={wiki} onAdd={(item) => take(item, true)} onDiscard={(item) => take(item, false)} />
}
