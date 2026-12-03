import type { Popover as PopoverPrimitive } from "@base-ui/react/popover"
import { useEffect, useId, useImperativeHandle, useRef, useState } from "react"
import { toast } from "sonner"

import { GLOSSARY_KINDS, type GlossaryTerm } from "@shared/protocol.ts"

import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Popover, PopoverContent } from "@/components/ui/popover"
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { ApiError, request } from "@/data/api"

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

/** The one popover a term is changed in, for every trigger that has its handle. Closing it saves, as leaving an editor
 *  does; Escape does not. One that could not be saved stays open, with the reason. */
export function TermPopover({ handle, terms, onChanged }: { handle: TermHandle; terms: GlossaryTerm[]; onChanged: () => void }) {
  const form = useRef<FormHandle>(null)
  return (
    <Popover
      handle={handle}
      onOpenChange={(open, details) => {
        const leaving = form.current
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
  // what it was when it was opened, and what the glossary was last seen to have: what is being typed is not replaced
  const [opened] = useState(entry)
  const [was, setWas] = useState(entry)
  const [draft, setDraft] = useState<GlossaryTerm>(entry ?? { term: "", translation: "", aliases: "", kind: "other" })
  const [error, setError] = useState<string | null>(null)
  const settled = useRef(false)
  const saving = useRef<Promise<boolean> | null>(null)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => void (mounted.current = false)
  }, [])

  const dirty = () =>
    !settled.current && (opened ? draft.translation !== opened.translation || draft.aliases !== opened.aliases || draft.kind !== opened.kind : draft.term.trim() !== "")

  const failed = async (e: unknown, what: string) => {
    const message = e instanceof Error ? e.message : String(e)
    // the popover is gone (another term was opened): what was typed is said, not lost
    if (!mounted.current) return void toast.error(`“${draft.term}” was not ${what}`, { description: `${message}. What you typed: ${draft.translation || "—"}${draft.aliases && ` (${draft.aliases})`}` })
    if (!(e instanceof ApiError) || e.status !== 409 || !opened) return setError(message)
    // changed elsewhere: what is there now is shown, and saving again is on top of it
    const now = (await request("listGlossary", {})).find((t) => t.term === opened.term) ?? null
    setWas(now)
    setError(now && JSON.stringify(seen(now)) !== JSON.stringify(was && seen(was)) ? `${message}: it is “${now.translation || "not decided"}” now. Save again to replace it.` : message)
  }
  const write = async () => {
    try {
      await request("setGlossaryTerm", { term: draft.term, ...seen(draft), was: was && seen(was) })
      settled.current = true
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
            <Input id={`${id}-term`} lang="en" value={draft.term} onChange={(event) => setDraft({ ...draft, term: event.target.value })} />
          </Field>
        )}
        <Field>
          <FieldLabel htmlFor={`${id}-korean`}>Korean</FieldLabel>
          <Input id={`${id}-korean`} lang="ko" value={draft.translation} onChange={(event) => setDraft({ ...draft, translation: event.target.value })} />
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-also`}>Also accepted</FieldLabel>
          <Input id={`${id}-also`} lang="ko" value={draft.aliases} onChange={(event) => setDraft({ ...draft, aliases: event.target.value })} />
          <FieldDescription>Separated by commas</FieldDescription>
        </Field>
        <Field>
          <FieldLabel htmlFor={`${id}-kind`}>Kind</FieldLabel>
          <Select value={draft.kind} onValueChange={(kind) => kind && setDraft({ ...draft, kind })}>
            <SelectTrigger id={`${id}-kind`} aria-label="Kind" className="w-full"><SelectValue /></SelectTrigger>
            <SelectContent>{GLOSSARY_KINDS.map((kind) => <SelectItem key={kind} value={kind}>{kind}</SelectItem>)}</SelectContent>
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
