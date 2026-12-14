import { ArrowDown01Icon, ArrowLeft01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useId, useState } from "react"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible"

import { type Article, type Evidence, factsOf, TAG_LABEL, type Wiki, type WikiEntry, type WikiFact } from "./types"

/** How many connected entries show before “more”. */
const CONNECTED = 8

/** One entry, a layer in: who or what it is, who and what it is connected to — each a way on to its own page — and what
 *  the book says of it in the order of time. A fact opens where it stands, on where it is said and who else it is about. */
export function EntryDetail({ entry, wiki, back, onBack, onOpen }: {
  entry: WikiEntry
  wiki: Wiki
  /** Where Back goes, by name. */
  back: string
  onBack: () => void
  onOpen: (entryId: string) => void
}) {
  const [allConnected, setAllConnected] = useState(false)
  const facts = factsOf(wiki, entry.id)
  const connected = connections(wiki, entry.id, facts)
  const shown = allConnected ? connected : connected.slice(0, CONNECTED)
  const article = wiki.articles?.find((a) => a.entryId === entry.id)
  const notes = useId()
  return (
    <div data-entry={entry.id} className="flex flex-col gap-5">
      <Button variant="ghost" size="sm" className="-ml-2 self-start" onClick={onBack}>
        <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={2} />
        {back}
      </Button>
      <header className="flex flex-col gap-1">
        <h2 className="text-xl font-medium">{entry.name}</h2>
        {entry.names.length > 0 && <p className="text-sm text-muted-foreground">{entry.names.join(" · ")}</p>}
        {!article && entry.summary && <p className="pt-2 leading-7">{entry.summary}</p>}
      </header>
      {article && <ArticleBody article={article} notes={notes} />}
      {connected.length > 0 && (
        <section className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Connected</h3>
          <div className="flex flex-wrap gap-1.5">
            {shown.map(({ other, together }) => (
              <Button key={other.id} variant="outline" size="sm" onClick={() => onOpen(other.id)} title={`${together} ${together === 1 ? "fact" : "facts"} together`}>
                {other.name}
              </Button>
            ))}
            {!allConnected && connected.length > CONNECTED && (
              <Button variant="ghost" size="sm" onClick={() => setAllConnected(true)}>+{connected.length - CONNECTED} more</Button>
            )}
          </div>
        </section>
      )}
      {article ? (
        <Sources article={article} wiki={wiki} notes={notes} />
      ) : (
        <section className="flex flex-col">
          <h3 className="pb-1 text-sm font-medium">In the book</h3>
          <ul className="flex flex-col">
            {facts.map((fact) => (
              <FactRow key={fact.id} fact={fact} entryId={entry.id} wiki={wiki} onOpen={onOpen} />
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}

/** The facts an article cites, numbered in the order they are first cited: the article's notes. */
const noteNumbers = (article: Article) => {
  const order = [...new Set([...article.lead, ...article.sections.flatMap((s) => s.sentences)].flatMap((s) => s.factIds))]
  return new Map(order.map((id, i) => [id, i + 1]))
}

/** An entry's article: its opening, then its sections, each sentence followed by the numbers of the notes it rests on. A
 *  number goes to its note at the end, as an encyclopedia's do. Until the translator keeps it, it says it is Claude's. */
function ArticleBody({ article, notes }: { article: Article; notes: string }) {
  const numbers = noteNumbers(article)
  const paragraph = (sentences: Article["lead"]) =>
    sentences.map((sentence, i) => (
      <span key={i}>
        {i > 0 && " "}
        {sentence.text}
        {sentence.factIds.map((id) => (
          // a button raised as a note number, not one inside <sup>: the reset makes <sup> lines 0 high, and the button with them
          <button key={id} type="button" className="px-px align-super text-[0.7em] leading-none text-primary hover:underline" onClick={() => document.getElementById(`${notes}-${numbers.get(id)}`)?.scrollIntoView({ block: "center", behavior: "smooth" })}>
            [{numbers.get(id)}]
          </button>
        ))}
      </span>
    ))
  return (
    <article data-article={article.entryId} className="flex flex-col gap-4">
      {article.status === "draft" && (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Badge variant="secondary">Draft</Badge>
          Written by Claude from {numbers.size} facts in the book.
        </p>
      )}
      <p className="leading-7">{paragraph(article.lead)}</p>
      {article.sections.map((section) => (
        <section key={section.title} className="flex flex-col gap-2">
          <h3 className="border-b pb-1 font-medium">{section.title}</h3>
          <p className="leading-7">{paragraph(section.sentences)}</p>
        </section>
      ))}
    </article>
  )
}

/** The notes of an article: for each number, where its fact is said. */
function Sources({ article, wiki, notes }: { article: Article; wiki: Wiki; notes: string }) {
  const numbers = noteNumbers(article)
  return (
    <section className="flex flex-col gap-2">
      <h3 className="border-b pb-1 font-medium">Sources</h3>
      <ol className="flex flex-col gap-3">
        {[...numbers].map(([factId, n]) => {
          const fact = wiki.facts.find((f) => f.id === factId)
          return (
            <li key={factId} id={`${notes}-${n}`} className="grid grid-cols-[2rem_1fr] gap-1 text-sm">
              <span className="text-muted-foreground tabular-nums">{n}.</span>
              <div className="flex flex-col gap-2">{fact?.evidence.map((e, i) => <Said key={i} evidence={e} wiki={wiki} />)}</div>
            </li>
          )
        })}
      </ol>
    </section>
  )
}

/** The entries an entry shares facts with, those it shares most with first. */
function connections(wiki: Wiki, entryId: string, facts: WikiFact[]) {
  const together = new Map<string, number>()
  for (const fact of facts) for (const id of fact.entryIds) if (id !== entryId) together.set(id, (together.get(id) ?? 0) + 1)
  return [...together]
    .map(([id, n]) => ({ other: wiki.entries.find((e) => e.id === id)!, together: n }))
    .filter(({ other }) => !!other)
    .sort((a, b) => b.together - a.together)
}

/** A fact: its year and its sentence; opened, where it is said and who else it is about. */
function FactRow({ fact, entryId, wiki, onOpen }: { fact: WikiFact; entryId: string; wiki: Wiki; onOpen: (entryId: string) => void }) {
  const others = fact.entryIds.filter((id) => id !== entryId).map((id) => wiki.entries.find((e) => e.id === id)).filter((e) => !!e)
  return (
    <li data-fact={fact.id} className="border-t">
      <Collapsible>
        <CollapsibleTrigger className="group flex w-full gap-3 py-3 text-left">
          <span className="w-10 shrink-0 text-sm leading-6 text-muted-foreground tabular-nums">{fact.date?.slice(0, 4)}</span>
          <span className="flex-1 leading-6">
            {fact.text}
            {fact.tags.map((tag) => (
              <Badge key={tag} variant={tag === "differs" ? "destructive" : "secondary"} className="ml-2 align-middle">{TAG_LABEL[tag]}</Badge>
            ))}
          </span>
          <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={2} className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-data-[panel-open]:rotate-180" />
        </CollapsibleTrigger>
        <CollapsibleContent className="flex flex-col gap-3 pb-3 pl-13">
          {fact.evidence.map((e, i) => (
            <Said key={i} evidence={e} wiki={wiki} />
          ))}
          {others.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 text-sm">
              <span className="text-muted-foreground">Also about</span>
              {others.map((other) => (
                <Button key={other.id} variant="outline" size="xs" onClick={() => onOpen(other.id)}>{other.name}</Button>
              ))}
            </div>
          )}
        </CollapsibleContent>
      </Collapsible>
    </li>
  )
}

/** Where a fact is said, in plain words: the book's paragraph, an outside source, or a sum worked out. */
export function Said({ evidence, wiki }: { evidence: Evidence; wiki: Wiki }) {
  const source = evidence.kind === "source" ? wiki.sources.find((s) => s.id === evidence.sourceId) : undefined
  return (
    <div className="flex flex-col gap-1 text-sm">
      <span className="text-muted-foreground">
        {evidence.kind === "book" && `The book, paragraph ${evidence.segmentId}`}
        {evidence.kind === "calc" && "Worked out"}
        {source && (
          <>
            <a className="text-foreground underline underline-offset-4" href={source.url} target="_blank" rel="noreferrer">{source.title}</a>, {source.publisher}
            {source.citesThisBook && " — this source cites the book itself"}
          </>
        )}
      </span>
      <blockquote className="border-l-2 pl-3">{evidence.kind === "calc" ? evidence.text : `“${evidence.quote}”`}</blockquote>
    </div>
  )
}
