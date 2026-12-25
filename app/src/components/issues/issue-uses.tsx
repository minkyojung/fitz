import { Alert02Icon, Tick02Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import { Table, TableBody, TableCell, TableRow } from "@/components/ui/table"

/** A place the book has the words an issue is about: the paragraph, its source and what it was translated as. */
export interface Use {
  segmentId: number
  source: string
  target: string | null
  /** The paragraph the issue is on. */
  here: boolean
}

/** Where the book has the words an issue is about, and whether each place says them as the glossary does: a place a
 *  line, to be run down by eye — the paragraph, its translation, its source, and the verdict. Over them the words and
 *  the form decided; under them how many differ. What a place says *instead* is not guessed at: only whether the
 *  decided form is there is known. Without a decided form there is no verdict, only the places. */
export function IssueUses({ words, form, uses, onOpen }: {
  words: string
  /** How the glossary says the words are translated, where it says. */
  form: string | null
  uses: Use[]
  onOpen?: (segmentId: number) => void
}) {
  const kept = (use: Use) => form !== null && use.target !== null && use.target.includes(form)
  const differing = form === null ? 0 : uses.filter((use) => use.target !== null && !kept(use)).length
  return (
    <section data-issue-uses className="flex flex-col gap-2">
      <div className="flex items-baseline gap-2">
        <h3 className="text-sm font-medium" lang="en">{words}</h3>
        <span className="text-xs text-muted-foreground">{uses.length} {uses.length === 1 ? "place" : "places"}</span>
        <span className="ml-auto text-sm">
          {form !== null ? <><span className="text-xs text-muted-foreground">Glossary </span><span lang="ko" className="font-medium">{form}</span></> : <span className="text-xs text-muted-foreground">Not in the glossary</span>}
        </span>
      </div>
      <div className="overflow-hidden rounded-lg border">
        <Table className="table-fixed">
          <TableBody>
            {uses.map((use) => (
              <TableRow key={use.segmentId} data-here={use.here || undefined} className="cursor-default data-here:bg-muted/50" onClick={() => onOpen?.(use.segmentId)}>
                <TableCell className="w-14 text-xs text-muted-foreground tabular-nums">¶{use.segmentId}</TableCell>
                <TableCell lang="ko" className="truncate">{use.target === null ? <span className="text-muted-foreground">Not translated yet</span> : <Marked text={use.target} words={form} />}</TableCell>
                <TableCell lang="en" className="truncate text-muted-foreground"><Marked text={use.source} words={words} /></TableCell>
                {form !== null && (
                  <TableCell className="w-9 text-right">
                    {use.target !== null && (
                      <HugeiconsIcon icon={kept(use) ? Tick02Icon : Alert02Icon} strokeWidth={2} role="img" aria-label={kept(use) ? "As the glossary has it" : "Not as the glossary has it"} className={kept(use) ? "ml-auto size-4 text-muted-foreground" : "ml-auto size-4 text-destructive"} />
                    )}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      {form !== null && <p className="text-xs text-muted-foreground">{differing === 0 ? "Every place has the glossary's form" : `${differing} of ${uses.length} ${uses.length === 1 ? "place does" : "places do"} not have the glossary's form`}</p>}
    </section>
  )
}

/** A text with some words of it in a stronger hand, where it has them (whatever their case). */
function Marked({ text, words }: { text: string; words: string | null }) {
  const from = words ? text.toLowerCase().indexOf(words.toLowerCase()) : -1
  if (from < 0) return text
  return <>{text.slice(0, from)}<span className="font-medium text-foreground">{text.slice(from, from + words!.length)}</span>{text.slice(from + words!.length)}</>
}
