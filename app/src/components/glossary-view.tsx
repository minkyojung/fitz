import { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import { Add01Icon, Search01Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useState } from "react"

import type { GlossaryTermInBook } from "@shared/protocol.ts"

import { TermPopover, type TermPayload } from "@/components/term-form"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty"
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group"
import { PopoverTrigger } from "@/components/ui/popover"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

/** The book's terms and their agreed Korean forms: the ones not decided first, then by the term. */
export function GlossaryView({ terms, onChanged, onGo }: {
  terms: GlossaryTermInBook[]
  /** Called once this view has changed what the server holds. */
  onChanged: () => void
  /** Go to a paragraph, in Translate. */
  onGo: (to: { segmentId: number; chapterId: number }) => void
}) {
  const [handle] = useState(() => PopoverPrimitive.createHandle<TermPayload>())
  const [filter, setFilter] = useState("")
  const needle = filter.trim().toLowerCase()
  const shown = terms
    .filter((t) => `${t.term} ${t.translation} ${t.aliases}`.toLowerCase().includes(needle))
    // the server gives them by the term; sorting keeps that order among the same
    .sort((a, b) => Number(a.translation !== "") - Number(b.translation !== ""))

  return (
    <div data-glossary className="flex flex-col gap-4 px-4 pb-8">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-lg font-medium">Glossary</h1>
        <span className="text-sm text-muted-foreground tabular-nums">{needle ? `${shown.length} of ${terms.length}` : `${terms.length} terms`}</span>
        <InputGroup className="ml-auto w-64">
          <InputGroupAddon><HugeiconsIcon icon={Search01Icon} strokeWidth={2} /></InputGroupAddon>
          <InputGroupInput
            aria-label="Filter terms"
            placeholder="Filter terms"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") setFilter("")
            }}
          />
        </InputGroup>
        <PopoverTrigger handle={handle} payload={{ term: null }} data-term-trigger="" render={<Button variant="outline" />}>
          <HugeiconsIcon icon={Add01Icon} strokeWidth={2} />
          Add term
        </PopoverTrigger>
      </div>
      {shown.length === 0 ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>{terms.length ? "No term matches" : "No terms yet"}</EmptyTitle>
            <EmptyDescription>{terms.length ? `None has “${filter.trim()}” in it, its Korean, or its other forms.` : "Add a name or a word whose Korean should be the same all through the book."}</EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Term</TableHead>
              <TableHead>Korean</TableHead>
              <TableHead>Also accepted</TableHead>
              <TableHead>Kind</TableHead>
              <TableHead className="text-right">Paragraphs</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {shown.map((t) => (
              <TableRow key={t.term} data-term={t.term}>
                <TableCell lang="en">
                  <PopoverTrigger handle={handle} payload={{ term: t.term }} data-term-trigger={t.term} render={<Button variant="ghost" size="sm" className="-ml-3" />}>
                    {t.term}
                  </PopoverTrigger>
                </TableCell>
                <TableCell lang="ko">{t.translation || <Badge variant="outline">Not decided</Badge>}</TableCell>
                <TableCell lang="ko" className="text-muted-foreground">{t.aliases}</TableCell>
                <TableCell className="text-muted-foreground">{t.kind}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {t.first ? (
                    <Button variant="ghost" size="xs" aria-label={`First of ${t.mentions}`} title="Go to the first" onClick={() => onGo(t.first!)}>{t.mentions}</Button>
                  ) : (
                    0
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
      <TermPopover handle={handle} terms={terms} onChanged={onChanged} />
    </div>
  )
}
