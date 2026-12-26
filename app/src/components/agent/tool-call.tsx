import { BookOpen01Icon, GlobalSearchIcon, Globe02Icon, LanguageSkillIcon, NoteEditIcon, PencilEdit02Icon, Search01Icon, TextIcon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"

import type { Item } from "@shared/fold.ts"
import { DECLINED, UNANSWERED } from "@shared/live-protocol.ts"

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
    const around = typeof field(input, "around") === "number" ? " and around it" : ""
    return ids.length === 1 ? `¶${ids[0]}${around}` : ids.length === 2 ? `¶${ids[0]} and ¶${ids[1]}` : `¶${ids[0]} and ${ids.length - 1} more`
  }
  return typeof chapter === "number" ? `chapter ${chapter}` : "paragraphs"
}

/** The site of a page Claude reads: its host, without www. */
function siteOf(input: unknown) {
  try {
    return new URL(String(field(input, "url"))).hostname.replace(/^www\./, "")
  } catch {
    return "a page"
  }
}

/** What a tool call does, read from what Claude gave it: as it runs, once done, and as a bare deed ("write ¶5"), which
 *  says what was not done. */
function describe(name: string, input: unknown): { icon: Icon; running: string; done: string; deed: string } {
  switch (name) {
    case "book":
      return { icon: BookOpen01Icon, running: "Looking at the book", done: "Looked at the book", deed: "look at the book" }
    case "read": {
      const what = readWhat(input)
      return { icon: TextIcon, running: `Reading ${what}`, done: `Read ${what}`, deed: `read ${what}` }
    }
    case "glossary":
      return { icon: LanguageSkillIcon, running: "Reading the glossary", done: "Read the glossary", deed: "read the glossary" }
    case "search": {
      const query = field(input, "query")
      const what = `“${typeof query === "string" ? query : ""}”${field(input, "side") === "target" ? " in the translation" : ""}`
      return { icon: Search01Icon, running: `Searching for ${what}`, done: `Searched for ${what}`, deed: `search for ${what}` }
    }
    case "set_translation": {
      const what = paragraph(input)
      return { icon: PencilEdit02Icon, running: `Writing ${what}`, done: `Wrote ${what}`, deed: `write ${what}` }
    }
    case "edit_translation": {
      const what = paragraph(input)
      return { icon: PencilEdit02Icon, running: `Changing words in ${what}`, done: `Changed words in ${what}`, deed: `change words in ${what}` }
    }
    case "set_glossary_term": {
      const term = field(input, "term")
      const what = typeof term === "string" ? `“${term}”` : "a term"
      return { icon: LanguageSkillIcon, running: `Setting ${what}`, done: `Set ${what}`, deed: `set ${what}` }
    }
    case "add_translator_note": {
      const what = paragraph(input)
      return { icon: NoteEditIcon, running: `Adding a note to ${what}`, done: `Added a note to ${what}`, deed: `add a note to ${what}` }
    }
    case "set_note":
      return { icon: NoteEditIcon, running: "Writing a note", done: "Wrote a note", deed: "write a note" }
    case "add_finding":
      return { icon: NoteEditIcon, running: "Putting a fact in the wiki's inbox", done: "Put a fact in the wiki's inbox", deed: "put a fact in the wiki's inbox" }
    case "WebSearch": {
      const query = field(input, "query")
      const what = `“${typeof query === "string" ? query : ""}”`
      return { icon: GlobalSearchIcon, running: `Searching the web for ${what}`, done: `Searched the web for ${what}`, deed: `search the web for ${what}` }
    }
    case "WebFetch": {
      const what = siteOf(input)
      return { icon: Globe02Icon, running: `Reading ${what}`, done: `Read ${what}`, deed: `read ${what}` }
    }
    default:
      return { icon: TextIcon, running: `Using ${name}`, done: `Used ${name}`, deed: `use ${name}` }
  }
}

const shown = (value: unknown) => (typeof value === "string" ? value : JSON.stringify(value, null, 2))

/** What Claude gave the tool, and what it answered unless that says nothing more than the line. */
function InputOutput({ input, result, failed }: { input: unknown; result?: unknown; failed: boolean }) {
  return (
    <div className="flex flex-col gap-2">
      <CodeBlock size="sm">
        <CodeBlockHeader>
          <CodeBlockTitle>Input</CodeBlockTitle>
        </CodeBlockHeader>
        <CodeBlockContent wrap className="max-h-64">{shown(input)}</CodeBlockContent>
      </CodeBlock>
      {result !== undefined && (
        <CodeBlock size="sm" variant={failed ? "destructive" : "default"}>
          <CodeBlockHeader>
            <CodeBlockTitle>{failed ? "Error" : "Output"}</CodeBlockTitle>
          </CodeBlockHeader>
          <CodeBlockContent wrap className="max-h-64">{shown(result)}</CodeBlockContent>
        </CodeBlock>
      )}
    </div>
  )
}

/** A tool Claude used: one line that says what it did, and opens on what went in and came out. A write the translator
 *  declined, or never answered, is no failure: said so quietly, as shadcn's denied tool is. `undone`: a write whose
 *  change was taken back. `writing`: Claude is still writing its input (shadcn's tool while its input streams) — the
 *  line says what it will do as far as the input shows, and is not yet one of the conversation's tools. */
export function ToolCall({ tool, undone = false, writing = false }: { tool: Tool; undone?: boolean; writing?: boolean }) {
  const name = toolName(tool.name)
  const { icon, running, done, deed } = describe(name, tool.input)
  const declined = tool.status === "error" && tool.result === DECLINED
  const unanswered = tool.status === "error" && tool.result === UNANSWERED
  const failed = tool.status === "error" && !declined && !unanswered
  const title = tool.status === "running" ? running : declined ? `Declined: ${deed}` : unanswered ? `Not answered: ${deed}` : failed ? `Couldn't ${deed}` : done
  return (
    <ActivityRow
      data-item={writing ? undefined : "tool"}
      data-live={writing || undefined}
      data-tool={name}
      data-status={tool.status}
      data-undone={undone || undefined}
      status={tool.status === "running" ? "running" : failed ? "error" : undefined}
      icon={<HugeiconsIcon icon={icon} strokeWidth={2} />}
      title={<span className={undone ? "line-through" : undefined}>{title}</span>}
      description={undone ? "undone" : undefined}
    >
      {tool.status !== "running" && <InputOutput input={tool.input} result={declined || unanswered ? undefined : tool.result} failed={failed} />}
    </ActivityRow>
  )
}
