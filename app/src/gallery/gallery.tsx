import { Moon02Icon, Sun03Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useState, type ReactNode } from "react"

import type { Item } from "@shared/fold.ts"
import { DECLINED, UNANSWERED, type Ask } from "@shared/live-protocol.ts"

import { AssistantText } from "@/components/agent/assistant-text"
import { ConversationView } from "@/components/agent/conversation-view"
import { Reasoning } from "@/components/agent/reasoning"
import { ToolCall } from "@/components/agent/tool-call"
import { UserMessage } from "@/components/agent/user-message"
import { WriteApproval } from "@/components/agent/write-approval"
import { useTheme } from "@/components/theme-provider"
import { Button } from "@/components/ui/button"
import { Trace } from "@/components/ui/trace"
import { recordings } from "@/gallery/fixtures"

/** As wide as the panel opens (App.tsx's CLAUDE_WIDTH), with its type size. */
function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex w-96 shrink-0 flex-col gap-2">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      <div className="flex flex-col gap-3 rounded-xl border bg-background p-3 text-sm">{children}</div>
    </section>
  )
}

const tool = (name: string, status: "running" | "done" | "error", input: unknown, result: unknown = null): Extract<Item, { type: "tool" }> => ({ type: "tool", id: `${name}-${status}`, name: `mcp__fitz__${name}`, input, status, result })

/** A write Claude asks to make, by what it writes: each preview the server works out. */
const ASKED: { label: string; ask: Ask }[] = [
  { label: "A first translation", ask: { toolUseId: "a1", tool: "set_translation", preview: { kind: "translation", segmentId: 5, before: "", after: "검사관이 마침내 찾아왔을 때 장부를 보여 달라고 했다. 마라는 말없이 장부를 건네고는 저울 쪽으로 다시 돌아갔다.", status: "untranslated", demoted: false } } },
  { label: "A confirmed translation changed", ask: { toolUseId: "a2", tool: "edit_translation", preview: { kind: "translation", segmentId: 7, before: "마라는 장부를 적었다. 아무도 시키지 않은 일이었다.", after: "마라는 회계장부를 적었다. 누가 시킨 일도 아니었다.", status: "confirmed", demoted: true } } },
  { label: "An author's note translated", ask: { toolUseId: "a3", tool: "set_note", preview: { kind: "note", segmentId: 9, noteId: 2, noteKind: "author", quote: "저울", source: "The scales were her mother's.", before: null, after: "저울은 그녀 어머니의 것이었다." } } },
  { label: "A translator's note added", ask: { toolUseId: "a4", tool: "add_translator_note", preview: { kind: "note", segmentId: 9, noteId: null, noteKind: "translator", quote: "장부", source: null, before: null, after: "원문의 ledger를 ‘장부’로 옮겼다." } } },
  { label: "A new term", ask: { toolUseId: "a5", tool: "set_glossary_term", preview: { kind: "term", term: "inspector", before: null, after: { translation: "검사관", aliases: "", kind: "other" } } } },
  { label: "A term's forms changed", ask: { toolUseId: "a6", tool: "set_glossary_term", preview: { kind: "term", term: "Mara", before: { translation: "마라", aliases: "", kind: "other" }, after: { translation: "마라", aliases: "메라", kind: "person" } } } },
]

/** Each piece in every state it has, made by hand where the recordings do not have it. */
function Pieces() {
  return (
    <div className="flex flex-wrap gap-6">
      <Panel title="UserMessage">
        <UserMessage text="이 책의 첫 장을 읽고, 세 번째 단락(¶3)이 무슨 내용인지 한 문장으로 말해 줘." />
        <UserMessage text="짧은 말" />
      </Panel>
      <Panel title="AssistantText">
        <AssistantText text={"마라는 아무도 시키지 않았는데 어느 겨울부터 장부에 들어오고 나가는 것을 적기 시작했고, 어느새 그 일은 그녀의 몫이 되었다.\n\n두 번째 문단입니다."} />
        <AssistantText text="쓰는 중인 글…" live />
      </Panel>
      <Panel title="Reasoning">
        <Trace>
          <Reasoning text="I need to find out which paragraph the user means by ¶5, so I'll read paragraph id 5 along with the paragraphs around it." />
          <Reasoning text="" />
          <Reasoning text="Still thinking about it" running />
          <Reasoning text="" running />
        </Trace>
      </Panel>
      <Panel title="ToolCall">
        <Trace>
          <ToolCall tool={tool("book", "done", {}, { title: "The Ledger", chapters: [] })} />
          <ToolCall tool={tool("read", "running", { ids: [5], around: 2 })} />
          <ToolCall tool={tool("read", "done", { ids: [3, 4, 5] }, { segments: [] })} />
          <ToolCall tool={tool("search", "done", { query: "ledger", side: "target" }, { matches: [], total: 0 })} />
          <ToolCall tool={tool("set_translation", "error", { id: 5, text: "…", expectVersion: 5 }, DECLINED)} />
          <ToolCall tool={tool("edit_translation", "error", { id: 6, quote: "장부", replacement: "회계장부", expectVersion: 1 }, UNANSWERED)} />
          <ToolCall tool={tool("search", "error", { query: "" }, "search: give some text to look for")} />
          <ToolCall tool={tool("edit_translation", "done", { id: 7, quote: "장부", replacement: "회계장부", expectVersion: 2 }, { id: 7 })} undone />
          <ToolCall tool={tool("set_glossary_term", "done", { term: "Mara", translation: "마라", expectTranslation: null })} />
          <ToolCall tool={tool("add_translator_note", "running", { id: 9, quote: "저울", body: "…", expectVersion: 1 })} />
          <ToolCall tool={tool("set_note", "done", { noteId: 2, body: "…", expectBody: null })} />
        </Trace>
      </Panel>
      {ASKED.map(({ label, ask }) => (
        <Panel key={ask.toolUseId} title={`WriteApproval: ${label}`}>
          <WriteApproval ask={ask} onAnswer={() => {}} />
        </Panel>
      ))}
    </div>
  )
}

/** The recorded conversations: where each ended, and the moments on the way. */
function Recordings() {
  return (
    <div className="flex flex-col gap-10">
      {recordings.map((recorded) => (
        <div key={recorded.name} className="flex flex-col gap-3">
          <h3 className="font-medium">{recorded.name}</h3>
          <div className="flex gap-6 overflow-x-auto pb-2">
            <Panel title="Ended">
              <ConversationView conversation={recorded.end} working={false} />
            </Panel>
            {recorded.moments.map((moment) => (
              <Panel key={moment.label} title={moment.label}>
                <ConversationView conversation={moment.state} working asks={moment.asks} />
              </Panel>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

/** The assistant panel's pieces, laid out to be looked at and changed: not part of the app (see gallery.html). */
export function Gallery() {
  const { theme, setTheme } = useTheme()
  const [tab, setTab] = useState<"pieces" | "recordings">("pieces")
  const dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches)
  return (
    <div className="flex min-h-svh flex-col gap-6 bg-muted/40 p-6">
      <header className="flex items-center gap-2">
        <h1 className="mr-4 font-medium">Assistant panel gallery</h1>
        <Button size="sm" variant={tab === "pieces" ? "secondary" : "ghost"} onClick={() => setTab("pieces")}>Pieces</Button>
        <Button size="sm" variant={tab === "recordings" ? "secondary" : "ghost"} onClick={() => setTab("recordings")}>Recordings</Button>
        <Button size="icon-sm" variant="ghost" className="ml-auto" aria-label="Dark or light" onClick={() => setTheme(dark ? "light" : "dark")}>
          <HugeiconsIcon icon={dark ? Sun03Icon : Moon02Icon} strokeWidth={2} />
        </Button>
      </header>
      {tab === "pieces" ? <Pieces /> : <Recordings />}
    </div>
  )
}
