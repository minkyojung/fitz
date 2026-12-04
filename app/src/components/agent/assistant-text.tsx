import { useId } from "react"
import Markdown, { type Components } from "react-markdown"

import { remarkPlugins, remarkRehypeOptions } from "@/components/agent/markdown-options"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { CodeBlock, CodeBlockContent } from "@/components/ui/code-block"

type Hast = { type: string; value?: string; children?: Hast[] }
/** The text in a piece of the tree as markdown made it: a code block's, drawn by the code block itself. */
const textOf = (node: Hast | undefined): string => (node?.type === "text" ? (node.value ?? "") : (node?.children ?? []).map(textOf).join(""))

/** The props react-markdown gives a component, but the piece of its syntax tree: not an attribute of the element. */
const own = <P extends { node?: unknown }>({ node, ...props }: P) => (void node, props)

/** How each thing markdown makes is drawn in the narrow panel: in the app's type, Korean breaking between words. What
 *  Claude's answers use — bold, quotes (a translation it proposes, so in the book's Korean face), lists — and what they
 *  may. A picture is not fetched (the page may load nothing from elsewhere): its words are said instead. A link opens
 *  in the person's browser (electron/main.ts opens a new window's https links there). */
const COMPONENTS: Components = {
  p: (props) => <p {...own(props)} />,
  strong: (props) => <strong className="font-semibold" {...own(props)} />,
  blockquote: (props) => <blockquote className="border-l-2 pl-3 font-['Noto_Serif_KR_Variable',serif] leading-[1.75]" {...own(props)} />,
  ul: (props) => <ul className="flex list-disc flex-col gap-1 pl-5" {...own(props)} />,
  ol: (props) => <ol className="flex list-decimal flex-col gap-1 pl-5" {...own(props)} />,
  h1: (props) => <h3 className="font-semibold" {...own(props)} />,
  h2: (props) => <h3 className="font-semibold" {...own(props)} />,
  h3: (props) => <h3 className="font-semibold" {...own(props)} />,
  h4: (props) => <h4 className="font-semibold" {...own(props)} />,
  h5: (props) => <h5 className="font-semibold" {...own(props)} />,
  h6: (props) => <h6 className="font-semibold" {...own(props)} />,
  code: (props) => <code className="rounded bg-muted px-1 py-0.5 font-mono text-[0.85em]" {...own(props)} />,
  pre: ({ node }) => (
    <CodeBlock size="sm">
      <CodeBlockContent wrap className="max-h-64">{textOf(node as Hast | undefined)}</CodeBlockContent>
    </CodeBlock>
  ),
  a: (props) => <a className="underline underline-offset-2" {...own(props)} target="_blank" rel="noreferrer" />,
  img: ({ alt }) => (alt ? <span>{alt}</span> : null),
  hr: () => <hr className="border-border" />,
  table: (props) => (
    <div className="max-w-full overflow-x-auto">
      <table className="text-xs" {...own(props)} />
    </div>
  ),
  th: (props) => <th className="border px-2 py-1 text-left font-semibold" {...own(props)} />,
  td: (props) => <td className="border px-2 py-1" {...own(props)} />,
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
