import { Item, ItemContent, ItemDescription, ItemGroup, ItemMedia, ItemTitle } from "@/components/ui/item"

/** What a judgment is made with, of one sort: where else the words are and how they were put there, the glossary's
 *  terms in the paragraph, what was decided in it before, what its translation was. */
export interface Evidence {
  title: string
  rows: {
    key: string
    /** What the line is of, before it: a paragraph's number, a date. */
    lead?: string
    text: React.ReactNode
    /** Under it, smaller: the source a translation is of. */
    more?: React.ReactNode
    /** The language of `text`, where it is the book's words. */
    lang?: "en" | "ko"
  }[]
}

/** The grounds for a judgment, under the paragraph it is about: a sort a group, with its lines. A sort with no line is
 *  not shown, and with none at all nothing is: an empty heading tells nothing. */
export function IssueEvidence({ evidence }: { evidence: Evidence[] }) {
  const some = evidence.filter((group) => group.rows.length)
  if (!some.length) return null
  return (
    <div data-issue-evidence className="contents">
      {some.map((group) => (
        <section key={group.title} className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">{group.title}</h3>
          <ItemGroup>
            {group.rows.map((row) => (
              <Item key={row.key} size="xs" className="flex-nowrap items-start gap-3 px-0 py-1.5">
                {row.lead && <ItemMedia className="w-12 shrink-0 justify-start pt-0.5 text-xs whitespace-nowrap text-muted-foreground tabular-nums">{row.lead}</ItemMedia>}
                <ItemContent className="min-w-0 gap-0.5">
                  <ItemTitle lang={row.lang} className="line-clamp-none font-normal">{row.text}</ItemTitle>
                  {row.more && <ItemDescription className="line-clamp-none">{row.more}</ItemDescription>}
                </ItemContent>
              </Item>
            ))}
          </ItemGroup>
        </section>
      ))}
    </div>
  )
}
