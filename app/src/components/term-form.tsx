import type { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import { useEffect, useId, useImperativeHandle, useRef, useState } from "react"
import { toast } from "sonner"

import { GLOSSARY_KINDS, type GlossaryTerm } from "@shared/protocol.ts"

import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent } from "@/components/ui/popover"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ApiError, request } from "@/data/api"
import { useDrafts } from "@/hooks/use-drafts"

/** Which term a trigger opens: one of the glossary, or a new one. */
export type TermPayload = { term: string } | { term: null }
export type TermHandle = PopoverPrimitive.Handle<TermPayload>

/** What the form is asked when its popover would close. */
interface FormHandle {
  key: string
  dirty: () => boolean
  /** Save what was changed. True once it is saved, or when there was nothing to save. */
  save: () => Promise<boolean>
}
const seen = ({ translation, aliases, kind }: GlossaryTerm) => ({ translation, aliases, kind })

/** The one popover a term is changed in, for every trigger that has its handle (each marked data-term-trigger, with its
 *  term; "" for a new one). Closing it saves, as leaving an editor does; Escape does not. One that could not be saved
 *  stays open, with the reason. A form filled in and not saved — the page was loaded again — opens again where its term
 *  is: at a trigger of it on screen, or the first. */
export function TermPopover({ handle, terms, onChanged }: { handle: TermHandle; terms: GlossaryTerm[]; onChanged: () => void }) {
  const form = useRef<FormHandle>(null)
  const drafts = useDrafts()
  useEffect(() => {
    const draft = drafts.term()
    if (!draft) return
    const triggers = [...document.querySelectorAll<HTMLElement>(`[data-term-trigger="${CSS.escape(draft.term ?? "")}"]`)]
    const shown = (el: HTMLElement) => {
      const r = el.getBoundingClientRect()
      return r.bottom > 0 && r.top < innerHeight
    }
    const trigger = triggers.find(shown) ?? triggers[0]
    if (trigger?.id) handle.open(trigger.id)
  }, [drafts, handle])
  return (
    <Popover
      handle={handle}
      onOpenChange={(open, details) => {
        const leaving = form.current
        // Escape lets what was filled in go
        if (details.reason === "escape-key" && !open) drafts.setTerm(null)
        if (!leaving || details.reason === "escape-key" || !leaving.dirty()) return
        // held open until it is saved — or, when another term is being opened, saved on the way
        if (!open) details.cancel()
        void leaving.save().then((saved) => {
          if (saved && form.current?.key === leaving.key) handle.close()
        })
      }}
    >
      {({ payload }) => {
        const opened = payload as TermPayload | undefined
        if (!opened) return null
        return (
          <PopoverContent align="start" className="w-80">
            <TermForm
              key={opened.term ?? ""}
              ref={form}
              entry={terms.find((t) => t.term === opened.term) ?? null}
              onSaved={onChanged}
              onDone={() => handle.close()}
            />
          </PopoverContent>
        )
      }}
    </Popover>
  )
}

/** A term and its agreed forms, to be changed; with no entry, a new term. */
function TermForm({ ref, entry, onSaved, onDone }: {
  ref: React.Ref<FormHandle>
  /** The term as the glossary has it now; null for a new one. */
  entry: GlossaryTerm | null
  onSaved: () => void
  onDone: () => void
}) {
  const id = useId()
  const drafts = useDrafts()
  // what it was when it was opened, and what the glossary was last seen to have: what is being typed is not replaced
  const [opened] = useState(entry)
  const differs = (d: GlossaryTerm) => (opened ? d.translation !== opened.translation || d.aliases !== opened.aliases || d.kind !== opened.kind : d.term.trim() !== "")
  // filled in before and not saved (lib/drafts.ts): it opens on that, saved on top of what the glossary had then
  const [kept] = useState(() => {
    const d = drafts.term()
    return d && d.term === (entry?.term ?? null) && differs(d.values) ? d : null
  })
  const [was, setWas] = useState<GlossaryTerm | null>(kept ? kept.was && { term: kept.values.term, ...kept.was } : entry)
  const [draft, setDraft] = useState<GlossaryTerm>(kept?.values ?? entry ?? { term: "", translation: "", aliases: "", kind: "other" })
  /** Fill in: kept as it is filled in, and nothing kept when it is what the glossary has. */
  const fill = (next: GlossaryTerm, seenNow: GlossaryTerm | null = was) => {
    setDraft(next)
    // the term and its forms, not what else the glossary says of it (where it is in the book)
    drafts.setTerm(differs(next) ? { term: opened?.term ?? null, values: { term: next.term, ...seen(next) }, was: seenNow && seen(seenNow) } : null)
  }
  const [error, setError] = useState<string | null>(null)
  const settled = useRef(false)
  const saving = useRef<Promise<boolean> | null>(null)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => void (mounted.current = false)
  }, [])

  const dirty = () => !settled.current && differs(draft)

  const failed = async (e: unknown, what: string) => {
    const message = e instanceof Error ? e.message : String(e)
    // the popover is gone (another term was opened): what was typed is said, not lost
    if (!mounted.current) return void toast.error(`“${draft.term}” was not ${what}`, { description: `${message}. What you typed: ${draft.translation || "—"}${draft.aliases && ` (${draft.aliases})`}` })
    if (!(e instanceof ApiError) || e.status !== 409 || !opened) return setError(message)
    // changed elsewhere: what is there now is shown, and saving again is on top of it
    const now = (await request("listGlossary", {})).find((t) => t.term === opened.term) ?? null
    setWas(now)
    fill(draft, now)
    setError(now && JSON.stringify(seen(now)) !== JSON.stringify(was && seen(was)) ? `${message}: it is “${now.translation || "not decided"}” now. Save again to replace it.` : message)
  }
  const write = async () => {
    try {
      await request("setGlossaryTerm", { term: draft.term, ...seen(draft), was: was && seen(was) })
      settled.current = true
      drafts.setTerm(null)
      onSaved()
      return true
    } catch (e) {
      await failed(e, "saved")
      return false
    }
  }
  // one at a time: a click outside asks to close twice (the press, and the focus lost), and until it is saved it is not
  const save = () => {
    if (!dirty()) return Promise.resolve(true)
    saving.current ??= write().finally(() => {
      saving.current = null
    })
    return saving.current
  }
  const remove = async () => {
    if (!was) return
    try {
      await request("removeGlossaryTerm", { term: draft.term, was: seen(was) })
      settled.current = true
      drafts.setTerm(null)
      onSaved()
      toast(`“${draft.term}” was taken out of the glossary`, { description: "⌘Z brings it back." })
      onDone()
    } catch (e) {
      await failed(e, "taken out")
    }
  }
  useImperativeHandle(ref, () => ({ key: opened?.term ?? "", dirty, save }))

  return (
    <form
      data-term-form
      onSubmit={(event) => {
        event.preventDefault()
        if (!opened && !draft.term.trim()) return
        void save().then((saved) => saved && onDone())
      }}
    >
      <FieldGroup className="gap-4">
        {opened ? (
          <div lang="en" className="truncate font-medium">{opened.term}</div>
        ) : (
          <Field>
            <FieldLabel htmlFor={`${id}-term`}>Term</FieldLabel>
            <Input id={`${id}-term`} lang="en" value={draft.term} onChange={(event) => fill({ ...draft, term: event.target.value })} />
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor={`${id}-korean`}>Korean</FieldLabel>
          <Input id={`${id}-korean`} lang="ko" value={draft.translation} onChange={(event) => fill({ ...draft, translation: event.target.value })} />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-also`}>Also accepted</FieldLabel>
          <Input id={`${id}-also`} lang="ko" value={draft.aliases} onChange={(event) => fill({ ...draft, aliases: event.target.value })} />
          <FieldDescription>Separated by commas</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-kind`}>Kind</FieldLabel>
          <Select value={draft.kind} onValueChange={(kind) => kind && fill({ ...draft, kind })}>
            <SelectTrigger id={`${id}-kind`} aria-label="Kind" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent><SelectGroup>{GLOSSARY_KINDS.map((kind) => <SelectItem key={kind} value={kind}>{kind}</SelectItem>)}</SelectGroup></SelectContent>
          </Select>
        </Field>
        {error && <FieldError>{error}</FieldError>}
        <div className="flex items-center justify-between gap-2">
          {opened ? <Button type="button" variant="ghost" size="sm" onClick={() => void remove()}>Remove</Button> : <span />}
          <Button type="submit" size="sm">{opened ? "Save" : "Add"}</Button>
        </div>
      </FieldGroup>
    </form>
  )
}
