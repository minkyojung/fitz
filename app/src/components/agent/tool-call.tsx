import { BookOpen01Icon, LanguageSkillIcon, NoteEditIcon, PencilEdit02Icon, Search01Icon, TextIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import type { Item } from "@shared/fold.ts"

import { ActivityRow } from "@/components/agent/activity-row"
import { CodeBlock, CodeBlockContent, CodeBlockHeader, CodeBlockTitle } from "@/components/ui/code-block"

type Tool = Extract<Item, { type: "tool" }>
type Icon = Parameters<typeof HugeiconsIcon>[0]["icon"]

/** A tool's own name: Claude Code knows them as mcp__fitz__read. */
export const toolName = (name: string) => name.replace(/^mcp__fitz__/, "")

const field = (input: unknown, key: string): unknown => (typeof input === "object" && input !== null ? (input as Record<string, unknown>)[key] : undefined)
const paragraph = (input: unknown) => (typeof field(input, "id") === "number" ? `¶${field(input, "id") as number}` : "a paragraph")

/** What reading these paragraphs is called: ¶3, ¶3 and ¶4, ¶3 and 4 more; or a chapter. */
function readWhat(input: unknown) {
  const ids = field(input, "ids")
  const chapter = field(input, "chapterId")
  if (Array.isArray(ids) && ids.length) {
    const around = typeof field(input, "around") === "number" ? ` and around it` : ""
    return ids.length === 1 ? `¶${ids[0]}${around}` : ids.length === 2 ? `¶${ids[0]} and ¶${ids[1]}` : `¶${ids[0]} and ${ids.length - 1} more`
  }
  return typeof chapter === "number" ? `chapter ${chapter}` : "paragraphs"
}

/** A tool's line as it runs, once done, and failed: by what it did, read from what Claude gave it. */
function describe(name: string, input: unknown): { icon: Icon; running: string; done: string; failed: string } {
  switch (name) {
    case "book":
      return { icon: BookOpen01Icon, running: "Looking at the book", done: "Looked at the book", failed: "Couldn't look at the book" }
    case "read": {
      const what = readWhat(input)
      return { icon: TextIcon, running: `Reading ${what}`, done: `Read ${what}`, failed: `Couldn't read ${what}` }
    }
    case "glossary":
      return { icon: LanguageSkillIcon, running: "Reading the glossary", done: "Read the glossary", failed: "Couldn't read the glossary" }
    case "search": {
      const query = field(input, "query")
      const what = `“${typeof query === "string" ? query : ""}”${field(input, "side") === "target" ? " in the translation" : ""}`
      return { icon: Search01Icon, running: `Searching for ${what}`, done: `Searched for ${what}`, failed: `Couldn't search for ${what}` }
    }
    case "set_translation": {
      const what = paragraph(input)
      return { icon: PencilEdit02Icon, running: `Writing ${what}`, done: `Wrote ${what}`, failed: `Didn't write ${what}` }
    }
    case "edit_translation": {
      const what = paragraph(input)
      return { icon: PencilEdit02Icon, running: `Changing words in ${what}`, done: `Changed words in ${what}`, failed: `Didn't change ${what}` }
    }
    case "set_glossary_term": {
      const term = field(input, "term")
      const what = typeof term === "string" ? `“${term}”` : "a term"
      return { icon: LanguageSkillIcon, running: `Setting ${what}`, done: `Set ${what}`, failed: `Didn't set ${what}` }
    }
    case "add_translator_note": {
      const what = paragraph(input)
      return { icon: NoteEditIcon, running: `Adding a note to ${what}`, done: `Added a note to ${what}`, failed: `Didn't add a note to ${what}` }
    }
    case "set_note":
      return { icon: NoteEditIcon, running: "Writing a note", done: "Wrote a note", failed: "Didn't write the note" }
    default:
      return { icon: TextIcon, running: `Using ${name}`, done: `Used ${name}`, failed: `Couldn't use ${name}` }
  }
}

const shown = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value, null, 2))

/** What Claude gave the tool and what it answered, as the trace pattern shows them. */
function InputOutput({ input, result, failed }: { input: unknown; result: unknown; failed: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <CodeBlock size="sm">
        <CodeBlockHeader>
          <CodeBlockTitle>Input</CodeBlockTitle>
        </CodeBlockHeader>
        <CodeBlockContent wrap className="max-h-64">{shown(input)}</CodeBlockContent>
      </CodeBlock>
      <CodeBlock size="sm" variant={failed ? "destructive" : "default"}>
        <CodeBlockHeader>
          <CodeBlockTitle>{failed ? "Error" : "Output"}</CodeBlockTitle>
        </CodeBlockHeader>
        <CodeBlockContent wrap className="max-h-64">{shown(result)}</CodeBlockContent>
      </CodeBlock>
    </div>
  )
}

/** A tool Claude used: one line that says what it did, and opens on what went in and came out. `undone`: a write
 *  whose change was taken back. */
export function ToolCall({ tool, undone = false }: { tool: Tool; undone?: boolean }) {
  const name = toolName(tool.name)
  const { icon, running, done, failed } = describe(name, tool.input)
  return (
    <ActivityRow
      data-item="tool"
      data-tool={name}
      data-status={tool.status}
      data-undone={undone || undefined}
      status={tool.status === "running" ? "running" : tool.status === "error" ? "error" : undefined}
      icon={<HugeiconsIcon icon={icon} strokeWidth={2} />}
      title={<span className={undone ? "line-through" : undefined}>{tool.status === "running" ? running : tool.status === "error" ? failed : done}</span>}
      description={undone ? "undone" : undefined}
    >
      {tool.status !== "running" && <InputOutput input={tool.input} result={tool.result} failed={tool.status === "error"} />}
    </ActivityRow>
  )
}
