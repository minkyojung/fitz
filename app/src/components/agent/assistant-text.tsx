import { useId } from "react"
import Markdown, { type Components } from "react-markdown"

import { remarkPlugins, remarkRehypeOptions } from "@/components/agent/markdown-options"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { Checkbox } from "@/components/ui/checkbox"
import { CodeBlock, CodeBlockContent } from "@/components/ui/code-block"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { cn } from "@/lib/utils"

type Hast = { type: string; value?: string; children?: Hast[] }
/** The text in a piece of the tree as markdown made it: a code block's, drawn by the code block itself. */
const textOf = (node: Hast | undefined): string => (node?.type === "text" ? (node.value ?? "") : (node?.children ?? []).map(textOf).join(""))

/** The props react-markdown gives a component, but the piece of its syntax tree (not an attribute of the element), with
 *  our classes put together with any markdown gives (a task list's `contains-task-list`, `task-list-item`). */
const own = <P extends { node?: unknown; className?: string }>({ node, className, ...props }: P, ours?: string) => (void node, { ...props, className: cn(ours, className) })

/** How each thing markdown makes is drawn in the narrow panel: in the app's type, Korean breaking between words. What
 *  Claude's answers use — bold, quotes (a translation it proposes, so in the book's Korean face), lists — and what they
 *  may. A picture is not fetched (the page may load nothing from elsewhere): its words are said instead. A link opens
 *  in the person's browser (electron/main.ts opens a new window's https links there). */
const COMPONENTS: Components = {
  p: (props) => <p {...own(props)} />,
  strong: (props) => <strong {...own(props, "font-semibold")} />,
  blockquote: (props) => <blockquote {...own(props, "border-l-2 pl-3 font-['Noto_Serif_KR_Variable',serif] leading-[1.75]")} />,
  // a task list's items carry their own checkbox: no bullet, and no room for one
  ul: (props) => <ul {...own(props, "flex list-disc flex-col gap-1 pl-5 [&.contains-task-list]:list-none [&.contains-task-list]:pl-0")} />,
  ol: (props) => <ol {...own(props, "flex list-decimal flex-col gap-1 pl-5 [&.contains-task-list]:list-none [&.contains-task-list]:pl-0")} />,
  li: (props) => <li {...own(props, "[&.task-list-item]:flex [&.task-list-item]:items-center [&.task-list-item]:gap-2")} />,
  // a task's box as the app draws one: shown, not changed — the answer is Claude's
  input: ({ type, checked }) => (type === "checkbox" ? <Checkbox checked={checked === true} readOnly aria-readonly tabIndex={-1} /> : null),
  h1: (props) => <h3 {...own(props, "font-semibold")} />,
  h2: (props) => <h3 {...own(props, "font-semibold")} />,
  h3: (props) => <h3 {...own(props, "font-semibold")} />,
  h4: (props) => <h4 {...own(props, "font-semibold")} />,
  h5: (props) => <h5 {...own(props, "font-semibold")} />,
  h6: (props) => <h6 {...own(props, "font-semibold")} />,
  code: (props) => <code {...own(props, "rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]")} />,
  pre: ({ node }) => (
    <CodeBlock size="sm">
      <CodeBlockContent wrap className="max-h-64">{textOf(node as Hast | undefined)}</CodeBlockContent>
    </CodeBlock>
  ),
  a: (props) => <a {...own(props, "underline underline-offset-2")} target="_blank" rel="noreferrer" />,
  img: ({ alt }) => (alt ? <span>{alt}</span> : null),
  hr: () => <hr className="border-border" />,
  // the app's table, made small for the panel, in a rounded box as the panel's code and questions are, its head on a
  // quiet ground: its cells wrap (between words) rather than widen it, and what is still too wide scrolls in the box
  table: (props) => (
    <div className="overflow-hidden rounded-xl border">
      <Table {...own(props, "text-xs")} />
    </div>
  ),
  thead: (props) => <TableHeader {...own(props, "bg-muted/50")} />,
  tbody: (props) => <TableBody {...own(props)} />,
  tr: (props) => <TableRow {...own(props)} />,
  th: (props) => <TableHead {...own(props, "h-8 px-2 font-medium whitespace-normal text-muted-foreground")} />,
  td: (props) => <TableCell {...own(props, "px-2 py-1.5 whitespace-normal")} />,
}

/** Claude's words: unframed, the panel's whole width, inside Claude's message — markdown drawn as the panel draws it.
 *  `live`: still being written (a mark not yet closed shows as it is until it is). Said in Korean, so lines break
 *  between words, not inside them. */
export function AssistantText({ text, live = false }: { text: string; live?: boolean }) {
  const answer = useId()
  return (
    <Bubble variant="ghost" data-item={live ? undefined : "text"} data-live={live || undefined}>
      <BubbleContent lang="ko" className="flex flex-col gap-3 break-keep">
        <Markdown remarkPlugins={remarkPlugins} remarkRehypeOptions={remarkRehypeOptions(answer)} components={COMPONENTS}>
          {text}
        </Markdown>
      </BubbleContent>
    </Bubble>
  )
}
