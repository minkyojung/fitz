import type { ArticleSentence, Evidence, FactTag, InboxItem, Tier, Wiki } from "@/components/wiki/types"

// The chapter 6 trial (hamburg/.context/wiki-trial/ch6.json), when it is on this machine: it is outside git, as it quotes
// the book. Shown in the gallery as it is; never built into the app, and never in the repository.
const found = import.meta.glob<Trial>("../../../.context/wiki-trial/ch6.json", { eager: true, import: "default" })

interface Trial {
  cards: { id: string; kind: Wiki["entries"][number]["kind"]; name: string; names: string[]; summary?: string }[]
  facts: { id: string; text: string; date?: string; tags?: string[]; cards: string[]; evidence: ({ segment: number; quote: string } | { calc: string })[] }[]
  sources?: { id: string; tier: string; title: string; in: string; url: string; cites_this_book?: boolean }[]
  inbox?: { id: string; fact: string; source: string; quote: string; reading: string; proposed_tag: string | null }[]
  articles?: { entry: string; status: string; lead: TrialSentence[]; sections: { title: string; sentences: TrialSentence[] }[] }[]
}
interface TrialSentence { text: string; facts: string[] }
/** The trial's tags, in Korean, as the page names them. */
const TAGS: Record<string, FactTag | undefined> = {
  "저자 견해": "author-view",
  "날짜 계산": "computed-date",
  "바깥 지식": "needs-source",
  "표현": "memo",
  "단위": "conversion",
  "암시": "allusion",
  "원서와 다름": "differs",
  "확인 필요": "needs-source",
}

export function trialWiki(): Wiki | null {
  const trial = Object.values(found)[0]
  if (!trial) return null
  const tags = (list: (string | null | undefined)[]) => [...new Set(list.map((t) => (t ? TAGS[t] : undefined)).filter((t): t is FactTag => !!t))]
  // the trial names things by words (an entry by a short name, a fact as “f01”); the wiki by numbers, given here in the trial's order
  const numbered = (ids: string[]) => new Map(ids.map((id, i) => [id, i + 1]))
  const entry = numbered(trial.cards.map((c) => c.id))
  const fact = numbered(trial.facts.map((f) => f.id))
  const source = numbered((trial.sources ?? []).map((s) => s.id))
  const sentence = (s: TrialSentence): ArticleSentence => ({ text: s.text, factIds: s.facts.map((id) => fact.get(id)!) })
  return {
    entries: trial.cards.map((c) => ({ id: entry.get(c.id)!, kind: c.kind, name: c.name, names: c.names, summary: c.summary })),
    facts: trial.facts.map((f) => ({
      id: fact.get(f.id)!,
      text: f.text,
      date: f.date,
      tags: tags(f.tags ?? []),
      // the trial is chapter 6 alone
      chapter: 6,
      entryIds: f.cards.map((id) => entry.get(id)!),
      evidence: f.evidence.map((e): Evidence => ("calc" in e ? { kind: "calc", text: e.calc } : { kind: "book", segmentId: e.segment, quote: e.quote })),
    })),
    sources: (trial.sources ?? []).map((s) => ({
      id: source.get(s.id)!,
      tier: Number(s.tier.slice(0, 1)) as Tier,
      title: s.title,
      publisher: s.in,
      url: s.url,
      citesThisBook: s.cites_this_book,
    })),
    inbox: (trial.inbox ?? []).map((i, n): InboxItem => ({
      id: n + 1,
      kind: "source",
      factId: fact.get(i.fact)!,
      sourceId: source.get(i.source)!,
      quote: i.quote,
      reading: i.reading,
      tag: tags([i.proposed_tag])[0],
    })),
    articles: (trial.articles ?? []).map((a) => ({
      entryId: entry.get(a.entry)!,
      status: a.status === "kept" ? "kept" : "draft",
      lead: a.lead.map(sentence),
      sections: a.sections.map((s) => ({ title: s.title, sentences: s.sentences.map(sentence) })),
    })),
  }
}
