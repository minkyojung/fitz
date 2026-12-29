import { Add01Icon, ArrowExpand01Icon, ArrowLeft01Icon, ArrowRight01Icon, BookOpen01Icon, Clock01Icon, CommentAdd01Icon, Moon02Icon, NoteAddIcon, PinIcon, SidebarLeftIcon, SidebarRightIcon, Sun03Icon } from "@hugeicons/core-free-icons"
import { HugeiconsIcon } from "@hugeicons/react"
import { useState, type ReactNode } from "react"
import { cn } from "cn"

import { makeAnchor } from "@shared/anchor.ts"
import type { Item } from "@shared/fold.ts"
import { memosOf } from "@shared/memo-marks.ts"
import { notesOf, type NoteMark } from "@shared/note-marks.ts"
import type { Doc, Memo, Note } from "@shared/protocol.ts"
import { DECLINED, UNANSWERED, WRITE_TOOLS, type Ask, type ContextUsage, type Effort, type ModelChoice, type PlanUsage } from "@shared/live-protocol.ts"

import { AssistantText } from "@/components/agent/assistant-text"
import { Compaction } from "@/components/agent/compaction"
import { Notice } from "@/components/agent/notice"
import { Refusal } from "@/components/agent/refusal"
import { Retrying } from "@/components/agent/retrying"
import { ModelEffort } from "@/components/agent/model-effort"
import { PromptInput } from "@/components/agent/prompt-input"
import { UsageCard, UsageDetails } from "@/components/agent/usage-card"
import { UsageGauge } from "@/components/agent/usage-gauge"
import { UsageLimit } from "@/components/agent/usage-limit"
import type { End } from "@/components/agent/blocks"
import { ConversationHeader, ConversationStatus, ConversationTitle } from "@/components/agent/conversation-header"
import { ConversationLog } from "@/components/agent/conversation-log"
import { ConversationStart } from "@/components/agent/conversation-start"
import { ConversationView } from "@/components/agent/conversation-view"
import { Reasoning } from "@/components/agent/reasoning"
import { partialJson } from "@/components/agent/partial-json"
import { ToolCall } from "@/components/agent/tool-call"
import { TurnEnd } from "@/components/agent/turn-end"
import { UserMessage } from "@/components/agent/user-message"
import { WriteApproval } from "@/components/agent/write-approval"
import { WritesLost } from "@/components/agent/writes-lost"
import { DocText } from "@/components/doc-text"
import { MemoForm } from "@/components/memo-form"
import { MemoList, MemosOpen } from "@/components/memo-list"
import { NoteMarks } from "@/components/note-mark"
import { TintedWords } from "@/components/tinted-words"
import { PanelButton } from "@/components/panel-button"
import { useTheme } from "@/components/theme-provider"
import { Breadcrumb, BreadcrumbItem, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from "@/components/ui/breadcrumb"
import { Bubble, BubbleContent } from "@/components/ui/bubble"
import { AppSidebar } from "@/components/app-sidebar"
import { Button } from "@/components/ui/button"
import { Message, MessageContent } from "@/components/ui/message"
import { Separator } from "@/components/ui/separator"
import { Textarea } from "@/components/ui/textarea"
import { Trace } from "@/components/ui/trace"
import { SidebarProvider } from "@/components/ui/sidebar"
import { recordings, type Recorded } from "@/gallery/fixtures"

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
  { label: "A translation the checks find wrong", ask: { toolUseId: "a1w", tool: "set_translation", preview: { kind: "translation", segmentId: 5, before: "", after: "검사관이 마침내 찾아왔을 때 장부를 보여 달라고 했다.", status: "untranslated", demoted: false }, findings: [{ segmentId: 5, kind: "term", term: "inspector", forms: ["감찰관"] }] } },
  { label: "A confirmed translation changed", ask: { toolUseId: "a2", tool: "edit_translation", preview: { kind: "translation", segmentId: 7, before: "마라는 장부를 적었다. 아무도 시키지 않은 일이었다.", after: "마라는 회계장부를 적었다. 누가 시킨 일도 아니었다.", status: "confirmed", demoted: true } } },
  { label: "An author's note translated", ask: { toolUseId: "a3", tool: "set_note", preview: { kind: "note", segmentId: 9, noteId: 2, noteKind: "author", quote: "저울", source: "The scales were her mother's.", before: null, after: "저울은 그녀 어머니의 것이었다." } } },
  { label: "A translator's note added", ask: { toolUseId: "a4", tool: "add_translator_note", preview: { kind: "note", segmentId: 9, noteId: null, noteKind: "translator", quote: "장부", source: null, before: null, after: "원문의 ledger를 ‘장부’로 옮겼다." } } },
  { label: "A new term", ask: { toolUseId: "a5", tool: "set_glossary_term", preview: { kind: "term", term: "inspector", before: null, after: { translation: "검사관", aliases: "", kind: "other" } } } },
  { label: "A term's forms changed", ask: { toolUseId: "a6", tool: "set_glossary_term", preview: { kind: "term", term: "Mara", before: { translation: "마라", aliases: "", kind: "other" }, after: { translation: "마라", aliases: "메라", kind: "person" } } } },
]

/** An answer with every kind of markdown the panel draws: what Claude's answers use first, then what they may. */
const MARKDOWN = `**¶5 (1장 다섯 번째 단락)**

> 검사관이 마침내 찾아왔을 때 장부를 보여 달라고 했다.

**문체에 대해**
아직 어미를 정하지 못했습니다. ¶3~5와 ¶8~9는 서술체 "~다"로 맞췄습니다.

번역 메모:
- "asked to see the books"는 *장부를 보자고 한* 것입니다.
- ~~그녀는~~ 마라로 유지했습니다.

1. 먼저 ¶5
2. 그다음 ¶6

## 제목은 작게

\`inline code\`와 블록:

\`\`\`
{ "id": 5, "expectVersion": 3 }
\`\`\`

| 원문 | 번역 |
| --- | --- |
| ledger | 장부 |
| inspector | 검사관 |

- [x] ¶5
- [ ] ¶6

[claude.ai](https://claude.ai), www.example.com, ![그림 설명](https://example.com/x.png), <b>HTML은 글자로</b>

---

각주도 됩니다[^1].

[^1]: 각주 내용.`

/** How a turn can end, by what is said under Claude's message. */
const ENDED: { label: string; end: End }[] = [
  { label: "Checked", end: { ms: 4622, verdict: { checked: [3], rounds: [[]] }, stopped: false, error: null } },
  { label: "Checked, and changed since", end: { ms: 4622, verdict: { checked: [3], rounds: [[]], versions: { 3: 6 } }, changed: [3], stopped: false, error: null } },
  { label: "Checked after being sent back twice", end: { ms: 18_486, verdict: { checked: [3, 4, 5, 6], rounds: [[{ segmentId: 3, kind: "term", term: "Mara", forms: ["마라"] }], [{ segmentId: 4, kind: "term", term: "inspector", forms: ["검사관"] }], []] }, stopped: false, error: null } },
  { label: "Something left wrong", end: { ms: 12_684, verdict: { checked: [3, 4], rounds: [[{ segmentId: 3, kind: "term", term: "Mara", forms: ["마라"] }, { segmentId: 4, kind: "note", noteId: 2, noteKind: "author", quote: "저울" }]] }, stopped: false, error: null } },
  { label: "Not checked", end: { ms: 64_000, verdict: { checked: [3], rounds: [], error: "the turn ended before it could be checked" }, stopped: false, error: null } },
  { label: "Nothing written", end: { ms: 4802, verdict: null, stopped: false, error: null } },
  { label: "Stopped", end: { ms: 5924, verdict: null, stopped: true, error: null } },
  { label: "Not signed in (before Claude said anything)", end: { ms: 55, verdict: null, stopped: false, error: "authentication_failed" } },
  { label: "Usage limit", end: { ms: 1200, verdict: null, stopped: false, error: "rate_limit" } },
  { label: "An error with no words of its own", end: { ms: 800, verdict: null, stopped: false, error: "api_error" } },
  { label: "From before times were kept", end: { ms: null, verdict: { checked: [3], rounds: [[]] }, stopped: false, error: null } },
]

/** The models Claude Code offered as it might (supportedModels()): made up here until the server asks. */
const MODELS: ModelChoice[] = [
  { value: "claude-opus-5-5", name: "Opus 5.5", efforts: ["low", "medium", "high", "xhigh", "max"] },
  { value: "claude-fable-5-2[1m]", name: "Fable 5.2", efforts: ["low", "medium", "high", "xhigh", "max"] },
  { value: "claude-sonnet-5-5", name: "Sonnet 5.5", efforts: ["low", "medium", "high"] },
  { value: "claude-haiku-5-5", name: "Haiku 5.5", efforts: ["low", "medium", "high"] },
]

/** The place to write, as the panel will have it: its model and effort chosen here, and kept while the gallery is open. */
function Composer({ text: initial = "", working = false, disabled = false, startModel = "claude-opus-5-5", className = "-mx-3 -mb-3 border-t p-3" }: { text?: string; working?: boolean; disabled?: boolean; startModel?: string; className?: string }) {
  const [text, setText] = useState(initial)
  const [model, setModel] = useState(startModel)
  const [effort, setEffort] = useState<Effort>("medium")
  return (
    <div className={className}>
      <PromptInput
        value={text}
        onChange={setText}
        onSubmit={() => setText("")}
        onStop={() => {}}
        working={working}
        disabled={disabled}
        leading={<ModelEffort models={MODELS} model={model} effort={effort} disabled={disabled} onEffort={setEffort} onModel={(next) => {
          setModel(next)
          // a model that cannot run at the effort chosen takes its nearest
          const efforts = MODELS.find((m) => m.value === next)?.efforts ?? []
          if (!efforts.includes(effort)) setEffort(efforts.at(-1) ?? "medium")
        }} />}
        usage={<UsageCard convId="gallery" canCompact={!disabled && !working} onCompact={() => {}} />}
      />
    </div>
  )
}

/** What the usage card holds, in each state it has. */
const WEEK = "2026-12-06T23:00:00.778780+00:00"
const PLAN: PlanUsage = { windows: [{ label: "Current week (all models)", percent: 28, resetsAt: WEEK }, { label: "Current week (Fable)", percent: 39, resetsAt: WEEK }] }
const row = (id: string, name: string, tokens: number, kind: "used" | "free" | "buffer" = "used") => ({ id, name, tokens, kind })
const USAGES: { label: string; usage: { context: ContextUsage | null; plan: PlanUsage | null } | undefined }[] = [
  {
    label: "a long conversation (Octave's figures)",
    usage: {
      context: { used: 686500, max: 1000000, percent: 68.65, rows: [row("system_prompt", "System prompt", 3000), row("system_tools", "System tools", 8000), row("mcp_instructions", "MCP server instructions", 1000), row("skills", "Skills", 6000), row("messages", "Messages", 670000), row("autocompact_buffer", "Autocompact buffer", 33000, "buffer"), row("free_space", "Free space", 280000, "free")] },
      plan: PLAN,
    },
  },
  {
    label: "after one answer (as measured 2026-12-05)",
    usage: { context: { used: 35246, max: 1000000, percent: 3.5246, rows: [row("mcp_tools", "MCP tools", 32957), row("mcp_instructions", "MCP server instructions", 767), row("messages", "Messages", 1522), row("autocompact_buffer", "Autocompact buffer", 33000, "buffer"), row("free_space", "Free space", 931754, "free")] }, plan: { windows: [{ label: "Current week (all models)", percent: 28, resetsAt: WEEK }, { label: "Current week (Fable)", percent: 40, resetsAt: WEEK }] } },
  },
  { label: "Claude Code not running", usage: { context: null, plan: PLAN } },
  { label: "with an API key (no plan)", usage: { context: { used: 35246, max: 1000000, percent: 3.5246, rows: [row("messages", "Messages", 35246), row("free_space", "Free space", 964754, "free")] }, plan: null } },
  { label: "being asked", usage: undefined },
]

/** The moment the limits are said from, in seconds since 1970. */
const NOW = Math.floor(Date.now() / 1000)

/** The compaction in the recording of one (compact.jsonl): its real summary. */
const compacted = recordings.find((r) => r.name === "compact")?.end.items.find((i) => i.type === "compact") as Extract<Item, { type: "compact" }> | undefined

/** The panel button in each state it has, at the right end of the window's header as it stands there. */
function PanelButtons() {
  return (
    <>
      {([
        [null, false, false, "closed, Claude at rest: nothing"],
        ["working", false, false, "closed, Claude at work"],
        ["waiting", false, false, "closed, Claude waiting for the translator's answer"],
        [null, true, false, "open: the conversation's head says it"],
        [null, false, true, "the conversation in the book's place: nothing to show beside it"],
      ] as const).map(([status, open, disabled, label]) => (
        <div key={label} className="flex flex-col gap-1">
          <span className="text-xs text-muted-foreground">{label}</span>
          <div className="-mx-3 flex h-12 items-center gap-2 border-y bg-background px-4">
            <span className="truncate text-muted-foreground">The Fish That Ate the Whale</span>
            <span className="text-muted-foreground">›</span>
            <span className="truncate">Prologue</span>
            <span className="ml-auto" />
            <PanelButton status={status} open={open} disabled={disabled} onToggle={() => {}} />
          </div>
        </div>
      ))}
    </>
  )
}

/** Each piece in every state it has, made by hand where the recordings do not have it. */
function Pieces() {
  return (
    <div className="flex flex-wrap gap-6">
      <Panel title="ConversationHeader">
        {/* the panel's own buttons, as they stand beside it */}
        {([
          [null, null, "a new conversation"],
          ["Octopus 문단 수정", null, "named, Claude at rest"],
          ["238 번역문", "working", "at work"],
          ["¶5를 옮겨서 번역문으로 넣어 줘", "waiting", "waiting for the translator's answer"],
          ["the octopus 문단을 다른 방식으로 맥락을 담아 수정해 줘. 용어집의 표기를 지켜 줘.", "working", "a long name, cut short"],
        ] as const).map(([title, status, label]) => (
          <div key={label} className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">{label}</span>
            <div className="-mx-3 border-y bg-background">
              <ConversationHeader title={title} status={status}>
                <Button variant="ghost" size="icon-sm" aria-label="Conversations">
                  <HugeiconsIcon icon={Clock01Icon} strokeWidth={2} />
                </Button>
                <Button variant="ghost" size="icon-sm" aria-label="New conversation">
                  <HugeiconsIcon icon={Add01Icon} strokeWidth={2} />
                </Button>
              </ConversationHeader>
            </div>
          </div>
        ))}
      </Panel>
      <Panel title="PanelButton: what Claude is doing, while the panel is closed">
        <PanelButtons />
      </Panel>
      <Panel title="ConversationStart: a conversation nothing has been said in">
        <StartAndWrite />
      </Panel>
      <Panel title="UserMessage">
        <UserMessage text="이 책의 첫 장을 읽고, 세 번째 단락(¶3)이 무슨 내용인지 한 문장으로 말해 줘." />
        <UserMessage text="짧은 말" />
        <UserMessage text="다섯 번째 단락을 옮겨 줘." onUndo={() => {}} />
      </Panel>
      <Panel title="AssistantText">
        <AssistantText text={"마라는 아무도 시키지 않았는데 어느 겨울부터 장부에 들어오고 나가는 것을 적기 시작했고, 어느새 그 일은 그녀의 몫이 되었다.\n\n두 번째 문단입니다."} />
        <AssistantText text="쓰는 중인 글…" live />
      </Panel>
      <Panel title="AssistantText: every kind of markdown">
        <AssistantText text={MARKDOWN} />
      </Panel>
      <Panel title="Reasoning">
        <Trace>
          <Reasoning text="I need to find out which paragraph the user means by ¶5, so I'll read paragraph id 5 along with the paragraphs around it." ms={2932} />
          <Reasoning text="Weighing the two readings of the clause against the glossary before I answer." ms={14_380} />
          <Reasoning text="" ms={1240} />
          {/* its time not known: none said */}
          <Reasoning text="An older thought, with no time." />
          <Reasoning text="Still thinking about it" running tokens={279} />
          <Reasoning text="" running tokens={1_204} />
          {/* before Claude Code has said a count */}
          <Reasoning text="" running />
        </Trace>
      </Panel>
      <Panel title="ToolCall">
        <Trace>
          <ToolCall tool={{ ...tool("set_translation", "running", partialJson('{"i')), id: "writing-1" }} writing />
          <ToolCall tool={{ ...tool("set_translation", "running", partialJson('{"id":57,"text":"검사관이 마침')), id: "writing-2" }} writing />
          <ToolCall tool={{ ...tool("read", "running", partialJson('{"ids":[3,4')), id: "writing-3" }} writing />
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
      {USAGES.map(({ label, usage }) => (
        <Panel key={label} title={`UsageCard: ${label}`}>
          <div className="rounded-xl border bg-popover p-4 shadow-md">
            <UsageDetails usage={usage} canCompact onCompact={() => {}} />
          </div>
        </Panel>
      ))}
      <Panel title="Model and effort">
        <Composer />
      </Panel>
      <Panel title="Model and effort: a model with fewer steps">
        <Composer startModel="claude-sonnet-5-5" />
      </Panel>
      <Panel title="PromptInput: empty">
        <Composer />
      </Panel>
      <Panel title="PromptInput: written">
        <Composer text={"¶5를 옮겨서 번역문으로 넣어 줘.\n용어집의 표기를 지켜 줘."} />
      </Panel>
      <Panel title="PromptInput: Claude at work">
        <Composer text="" working />
      </Panel>
      <Panel title="PromptInput: not signed in">
        <Composer disabled />
      </Panel>
      <Panel title="UsageGauge: the usage button's own mark, its needle at how full the context is">
        {[false, true].map((arc) => (
          <div key={String(arc)} className="flex flex-col gap-1">
            <span className="text-xs text-muted-foreground">{arc ? "the needle, and what is used of the arc" : "the needle alone"}</span>
            <div className="flex items-center gap-3">
              {[0, 25, 50, 85, 97].map((percent) => (
                <div key={percent} className="flex flex-col items-center gap-1">
                  <Button variant="ghost" size="icon-sm" className="rounded-full text-muted-foreground" aria-label={`${percent}%`}>
                    <UsageGauge percent={percent} arc={arc} />
                  </Button>
                  <span className="text-[11px] text-muted-foreground tabular-nums">{percent}%</span>
                </div>
              ))}
            </div>
          </div>
        ))}
      </Panel>
      <Panel title="UsageLimit">
        <UsageLimit onDismiss={() => {}} now={NOW} limit={{ status: "allowed_warning", window: "five_hour", resetsAt: NOW + 3 * 3600, utilization: 0.8 }} />
        <UsageLimit now={NOW} limit={{ status: "allowed_warning", window: "seven_day", resetsAt: NOW + 117_457, utilization: null }} />
        <UsageLimit onDismiss={() => {}} now={NOW} limit={{ status: "rejected", window: "five_hour", resetsAt: NOW + 3 * 3600, utilization: null }} />
        <UsageLimit now={NOW} limit={{ status: "rejected", window: null, resetsAt: null, utilization: null }} />
        <p className="text-xs text-muted-foreground">While the limit allows (as on 2026-12-05: weekly, 27% used), nothing is said.</p>
      </Panel>
      <Panel title="UsageLimit: where it goes in the panel">
        <ConversationLog className="-mx-3 -mt-3">
          <ConversationView conversation={{ items: [{ type: "user", uuid: "u1", text: "¶6도 옮겨 줘." }], live: null, compacting: false, retry: null }} working={false} />
        </ConversationLog>
        <div className="-mx-3 -mb-3 flex flex-col gap-2 border-t p-3">
          <UsageLimit onDismiss={() => {}} now={NOW} limit={{ status: "allowed_warning", window: "five_hour", resetsAt: NOW + 3 * 3600, utilization: 0.8 }} />
          <Textarea rows={2} placeholder="Message Claude" className="resize-none" />
        </div>
      </Panel>
      <Panel title="Retrying">
        <Retrying retry={{ attempt: 2, max: 10, delayMs: 4000, error: "overloaded" }} />
        <Retrying retry={{ attempt: 1, max: 10, delayMs: 500, error: "unknown" }} />
        <ConversationLog className="-mx-3 -mb-3">
          <ConversationView
            conversation={{ items: [{ type: "user", uuid: "u2", text: "¶5를 옮겨 줘." }, { type: "tool", id: "t1", name: "mcp__fitz__read", input: { ids: [5] }, status: "done", result: {} }], live: null, compacting: false, retry: { attempt: 3, max: 10, delayMs: 8000, error: "overloaded" } }}
            working
          />
        </ConversationLog>
      </Panel>
      <Panel title="ConversationLog: a long conversation, as the panel scrolls it">
        <div className="-mx-3 -mt-3 h-96 border-b">
          <ConversationLog className="h-full">
            <ConversationView conversation={LONG.end} working={false} />
          </ConversationLog>
        </div>
        <p className="text-xs text-muted-foreground">Opens at the end. Scroll up: the button takes you back down.</p>
      </Panel>
      <Panel title="Compaction">
        <Compaction item={null} />
        {compacted && <Compaction item={compacted} />}
        {compacted && <Compaction item={{ ...compacted, trigger: null, before: null, after: null, ms: null }} />}
        <Compaction item={{ type: "compact", trigger: "auto", before: 201_334, after: 18_250, ms: 41_200, summary: null, error: null }} />
        <Compaction item={{ type: "compact", trigger: null, before: null, after: null, ms: null, summary: null, error: "Conversation too long to summarize" }} />
      </Panel>
      <Panel title="Refusal: answered by another model">
        <Refusal refusal={{ model: "claude-opus-5-5", fallback: "claude-sonnet-5-5", explanation: null }} />
        <Refusal refusal={{ model: "claude-opus-5-5", fallback: "claude-sonnet-5-5", explanation: "This request touches on a topic the model is not able to help with." }} />
      </Panel>
      <Panel title="Refusal: answered by none">
        <Refusal refusal={{ model: "claude-opus-5-5", fallback: null, explanation: null }} />
        <Refusal refusal={{ model: "claude-opus-5-5", fallback: null, explanation: "This request touches on a topic the model is not able to help with." }} />
      </Panel>
      <Panel title="Refusal: where it goes in the conversation">
        <UserMessage text="¶12를 옮겨 줘." />
        <Message>
          <MessageContent className="gap-3">
            <Refusal refusal={{ model: "claude-opus-5-5", fallback: "claude-sonnet-5-5", explanation: null }} />
            <AssistantText text="¶12를 옮겼습니다. 번역문을 확인해 주세요." />
          </MessageContent>
        </Message>
        <UserMessage text="¶13도." />
        <Message>
          <MessageContent className="gap-3">
            <Refusal refusal={{ model: "claude-opus-5-5", fallback: null, explanation: null }} />
            <TurnEnd end={{ ms: 3400, error: null, stopped: false, verdict: null }} />
          </MessageContent>
        </Message>
      </Panel>
      <Panel title="Notice">
        <Notice level="notice" content="Context left until auto-compact: 12%" />
        <Notice level="suggestion" content="Tip: /compact keeps the conversation going when it grows long." />
        <Notice level="warning" content="The hook that adds where the translator is did not answer in time; the message went without it." />
        <p className="text-xs text-muted-foreground">Level "info" Claude Code keeps to its own transcript view: nothing is shown.</p>
      </Panel>
      <Panel title="WritesLost">
        <WritesLost lost={{ code: "ENOSPC", what: ["transcript"] }} />
        <WritesLost lost={{ code: "EDQUOT", what: ["transcript", "global_config"] }} />
        <p className="text-xs text-muted-foreground">Only Claude Code's own settings lost (global_config): nothing is shown.</p>
      </Panel>
      <Panel title="WritesLost: where it goes in the panel">
        <ConversationLog className="-mx-3 -mt-3">
          <ConversationView conversation={{ items: [{ type: "user", uuid: "u3", text: "¶6도 옮겨 줘." }, { type: "text", text: "¶6을 옮겼습니다." }], live: null, compacting: false, retry: null }} working={false} />
        </ConversationLog>
        <div className="-mx-3 -mb-3 flex flex-col gap-2 border-t p-3">
          <WritesLost lost={{ code: "ENOSPC", what: ["transcript"] }} />
          <Textarea rows={2} placeholder="Message Claude" className="resize-none" />
        </div>
      </Panel>
      {ENDED.map(({ label, end }) => (
        <Panel key={label} title={`TurnEnd: ${label}`}>
          <Message>
            <MessageContent className="gap-3">
              {!end.error && (
                <Bubble variant="ghost">
                  <BubbleContent lang="ko">답한 글입니다.</BubbleContent>
                </Bubble>
              )}
              <TurnEnd end={end} />
            </MessageContent>
          </Message>
        </Panel>
      ))}
      {ASKED.map(({ label, ask }) => (
        <Panel key={ask.toolUseId} title={`WriteApproval: ${label}`}>
          <WriteApproval ask={ask} onAnswer={() => {}} />
        </Panel>
      ))}
    </div>
  )
}

/** The writes in a recording that were made: as if they stand in the book, or were all taken back. */
const writes = (recorded: Recorded) => recorded.end.items.flatMap((item) => (item.type === "tool" && WRITE_TOOLS.includes(item.name) && item.status === "done" ? [item.id] : []))
const NONE = new Set<string>()

/** The empty conversation over the place to write: a way to begin, chosen, is put in it. */
function StartAndWrite() {
  const [text, setText] = useState("")
  return (
    <div className="flex h-[28rem] flex-col">
      <div className="flex min-h-0 flex-1 flex-col justify-center">
        <ConversationStart onStart={setText} />
      </div>
      <Textarea rows={2} value={text} onChange={(event) => setText(event.target.value)} placeholder="Message Claude" className="resize-none" />
    </div>
  )
}

/** The longest recorded conversation, for the log's scrolling. */
const LONG = recordings.reduce((a, b) => (b.end.items.length > a.end.items.length ? b : a))

/** The recorded conversations: where each ended — its writes standing, and taken back — and the moments on the way.
 *  (A recording has no verdict: the server gives it, not Claude Code.) */
function Recordings() {
  return (
    <div className="flex flex-col gap-10">
      {recordings.map((recorded) => (
        <div key={recorded.name} className="flex flex-col gap-3">
          <h3 className="font-medium">{recorded.name}</h3>
          <div className="flex gap-6 overflow-x-auto pb-2">
            <Panel title="Ended">
              <ConversationLog className="-m-3">
                <ConversationView conversation={recorded.end} working={false} changes={{ standing: new Set(writes(recorded)), undone: NONE }} onUndo={() => {}} />
              </ConversationLog>
            </Panel>
            {recorded.readBack && (
              <Panel title="Opened again, from Claude Code's file">
                <ConversationLog className="-m-3">
                  <ConversationView conversation={recorded.readBack} working={false} />
                </ConversationLog>
              </Panel>
            )}
            {writes(recorded).length > 0 && (
              <Panel title="Ended, its writes taken back">
                <ConversationLog className="-m-3">
                  <ConversationView conversation={recorded.end} working={false} changes={{ standing: NONE, undone: new Set(writes(recorded)) }} onUndo={() => {}} />
                </ConversationLog>
              </Panel>
            )}
            {recorded.moments.map((moment) => (
              <Panel key={moment.label} title={moment.label}>
                <ConversationLog className="-m-3">
                  <ConversationView conversation={moment.state} working asks={moment.asks} />
                </ConversationLog>
              </Panel>
            ))}
          </div>
        </div>
      ))}
    </div>
  )
}

/** How wide the conversation is drawn in the middle of the window: the book's line, and shadcn's chat. */
const WIDTHS = [
  { label: "38rem: the book's line", className: "max-w-[38rem]" },
  { label: "42rem", className: "max-w-2xl" },
  { label: "48rem: shadcn's chat", className: "max-w-3xl" },
] as const

/** The conversation in the middle of the window, in place of the book (sidebar-08's inset): how wide it is drawn there,
 *  and whether its head is the window's header or a row of its own under it. */
function ChatPage() {
  const [width, setWidth] = useState(0)
  const [oneRow, setOneRow] = useState(true)
  const w = WIDTHS[width]!.className
  const title = "¶5를 옮겨서 번역문으로 넣어 줘"
  const actions = (
    <>
      <Button variant="ghost" size="icon-sm" aria-label="Conversations">
        <HugeiconsIcon icon={Clock01Icon} strokeWidth={2} />
      </Button>
      <Button variant="ghost" size="icon-sm" aria-label="New conversation">
        <HugeiconsIcon icon={Add01Icon} strokeWidth={2} />
      </Button>
    </>
  )
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <span className="mr-2 text-xs text-muted-foreground">Width</span>
        {WIDTHS.map((option, i) => (
          <Button key={option.label} size="sm" variant={i === width ? "secondary" : "ghost"} onClick={() => setWidth(i)}>{option.label}</Button>
        ))}
        <span className="mr-2 ml-6 text-xs text-muted-foreground">Head</span>
        <Button size="sm" variant={oneRow ? "secondary" : "ghost"} onClick={() => setOneRow(true)}>The window's header</Button>
        <Button size="sm" variant={oneRow ? "ghost" : "secondary"} onClick={() => setOneRow(false)}>A row of its own</Button>
      </div>
      {/* as wide as the middle of a 1440 px window with the sidebar open; as tall as a laptop's */}
      <div className="flex h-[44rem] w-[66rem] max-w-full flex-col overflow-hidden rounded-xl border bg-background text-sm">
        <header className="flex h-(--header-height) shrink-0 items-center gap-2">
          <div className="flex min-w-0 items-center gap-2 px-4">
            <Button variant="ghost" size="icon-sm" className="-ml-1 shrink-0" aria-label="Toggle Sidebar">
              <HugeiconsIcon icon={SidebarLeftIcon} strokeWidth={2} />
            </Button>
            <Separator orientation="vertical" className="mr-2 shrink-0 data-vertical:h-4 data-vertical:self-auto" />
            <Breadcrumb className="min-w-0">
              <BreadcrumbList className="flex-nowrap">
                <BreadcrumbItem className="min-w-0 shrink-[2] truncate">The Inspector</BreadcrumbItem>
                <BreadcrumbSeparator className="shrink-0" />
                {oneRow ? (
                  <BreadcrumbItem className="min-w-0 gap-2">
                    <ConversationStatus status="working" />
                    <BreadcrumbPage className="flex min-w-0"><ConversationTitle title={title} /></BreadcrumbPage>
                  </BreadcrumbItem>
                ) : (
                  <BreadcrumbItem><BreadcrumbPage>Claude</BreadcrumbPage></BreadcrumbItem>
                )}
              </BreadcrumbList>
            </Breadcrumb>
          </div>
          <div className="mr-3 ml-auto flex shrink-0 items-center gap-1">
            {oneRow && actions}
            {/* nothing else to show beside the conversation yet: the panel is not opened */}
            <Button variant="ghost" size="icon-sm" aria-label="Side panel" title="Nothing to show beside the conversation" disabled>
              <HugeiconsIcon icon={SidebarRightIcon} strokeWidth={2} />
            </Button>
          </div>
        </header>
        {!oneRow && (
          <div className={`mx-auto w-full ${w}`}>
            <ConversationHeader title={title} status="working">{actions}</ConversationHeader>
          </div>
        )}
        <ConversationLog className="min-h-0 flex-1" contentClassName={`mx-auto w-full ${w}`}>
          <ConversationView conversation={LONG.end} working={false} />
        </ConversationLog>
        <Composer className={`mx-auto w-full shrink-0 p-3 pt-1 ${w}`} />
      </div>
      <p className="text-xs text-muted-foreground">The conversation scrolls the whole width (its scrollbar at the window's edge); what is said in it, and the place to write, keep to the width chosen.</p>
    </div>
  )
}

/** The assistant panel's pieces, laid out to be looked at and changed: not part of the app (see gallery.html). */
const SIDEBAR_BOOK = { id: 1, title: "The Fish That Ate the Whale", author: "Rich Cohen" }
const SIDEBAR_CHAPTERS = [
  ["Dedication", 1, 1, 0], ["Epigraph", 4, 2, 0], ["Preface", 7, 3, 0], ["Prologue", 33, 32, 8], ["1: Selma", 15, 15, 4], ["2: Ripes", 19, 19, 7], ["3: The Fruit Jobber", 9, 9, 5],
].map(([title, segmentCount, translatedCount, sourceChangedCount], idx) => ({ id: idx + 1, idx, title: String(title), startPage: null, segmentCount: Number(segmentCount), translatedCount: Number(translatedCount), confirmedCount: 0, verifiedCount: 0, sourceChangedCount: Number(sourceChangedCount) }))

/** The window's corners, drawn as measured (2026-12-06, the app's window captured without its shadow: a circle fitted
 *  to the corner's edge, 0.2 px off): 16 px. The middle's corner
 *  and its gap add up to 16 for the two curves to run side by side; shadcn's own (8 and 18) is rounder than the
 *  window's. A round button at the middle's corner stands as far from its top as from its side. */
function Corners() {
  // shadcn's own, rounder than the window; and the pair chosen (index.css: --frame-gap, --frame-radius), the button as
  // far from the middle's top as from its side
  const frames = [
    { label: "shadcn's own: gap 8, corner 18 — rounder than the window", gap: 8, radius: 18, top: 8, side: 4 },
    // the middle comes out by 4 and keeps its header where it stood: the button 12 from its top, and 12 from its side
    { label: "As the window has it: gap 4, corner 12", gap: 4, radius: 12, top: 12, side: 12 },
  ]
  return (
    <div className="flex flex-wrap gap-6">
      {frames.map(({ label, gap, radius, top, side }) => (
        <section key={label} className="flex flex-col gap-2">
          <h3 className="max-w-[20rem] text-xs font-medium text-muted-foreground">{label}</h3>
          <div className="relative h-40 w-80 overflow-hidden rounded-[16px] border bg-sidebar shadow-sm">
            <div className="absolute left-16 bg-background shadow-sm" style={{ borderRadius: radius, top: gap, right: gap, bottom: gap }}>
              <Button variant="ghost" size="icon-sm" aria-label="Open as a page" className="absolute rounded-full bg-muted text-muted-foreground" style={{ top, right: side }}>
                <HugeiconsIcon icon={ArrowExpand01Icon} strokeWidth={2} />
              </Button>
            </div>
          </div>
        </section>
      ))}
    </div>
  )
}

/** The window's sidebar under the window's buttons, where Electron puts them (electron/main.ts: x 16, y 21), with a
 *  line at their left edge: what is under them starts on it. */
function SidebarAlign() {
  return (
    <div className="flex flex-wrap items-start gap-6">
      <Corners />
      <TriggerBeside />
      <section className="flex flex-col gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">Under the window's buttons: everything starts at 16 px, as they do</h3>
        <div className="relative h-[34rem] w-[17rem] overflow-hidden rounded-xl border bg-sidebar">
          <div aria-hidden className="pointer-events-none absolute top-[21px] left-[16px] z-20 flex gap-[9px]">
            {["bg-[#ff5f57]", "bg-[#febc2e]", "bg-[#28c840]"].map((color) => <span key={color} className={cn("size-[14px] rounded-full", color)} />)}
          </div>
          <div aria-hidden className="pointer-events-none absolute inset-y-0 left-[16px] z-20 w-px bg-red-500/40" />
          <SidebarProvider className="h-full min-h-0">
            {/* the inset sidebar's own frame (its container's --sidebar-pad), which the static one has not */}
            <div className="h-full p-(--sidebar-pad)">
              <AppSidebar collapsible="none" book={SIDEBAR_BOOK} stage="translate" onStage={() => {}} chapters={SIDEBAR_CHAPTERS} selectedId={2} onPick={() => {}} middle="chapter" glossary={{ undecided: 3, onOpen: () => {} }} onChat={() => {}} onSettings={() => {}} />
            </div>
          </SidebarProvider>
        </div>
      </section>
    </div>
  )
}

/** The window's own controls beside its buttons, drawn where the app measured them (2026-12-06): the buttons at x 16,
 *  y 21, 14 px across and 9 apart, their middle at 28; the sidebar's trigger 12 px before where Electron begins the
 *  title (its icon at 88); back and forward, with the sidebar open, ending as far in from its items' ground as its
 *  content starts (their icons end at 240); with it away, after the trigger, 2 px apart. A browser has neither the
 *  buttons nor the place, so this draws them. */
function TriggerBeside() {
  const lights = (
    <div aria-hidden className="absolute top-[21px] left-[16px] flex gap-[9px]">
      {["bg-[#ff5f57]", "bg-[#febc2e]", "bg-[#28c840]"].map((color) => <span key={color} className={cn("size-[14px] rounded-full", color)} />)}
    </div>
  )
  const control = (label: string, icon: typeof SidebarLeftIcon, left: number, more: { disabled?: boolean } = {}) => (
    <Button variant="ghost" size="icon-sm" aria-label={label} className="absolute top-3 text-muted-foreground" style={{ left }} disabled={more.disabled}>
      <HugeiconsIcon icon={icon} strokeWidth={2} />
    </Button>
  )
  return (
    <section className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">Sidebar open: back and forward at its top row's right end</h3>
        <div className="relative h-14 w-[16rem] overflow-hidden rounded-[16px] border bg-sidebar">
          {lights}
          {control("Toggle Sidebar", SidebarLeftIcon, 80)}
          {control("Back", ArrowLeft01Icon, 248 - 66)}
          {control("Forward", ArrowRight01Icon, 248 - 32, { disabled: true })}
        </div>
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">Sidebar away: after the trigger; the header begins 8 px after them</h3>
        <div className="relative h-14 w-[26rem] overflow-hidden rounded-[16px] border bg-background">
          {lights}
          {control("Toggle Sidebar", SidebarLeftIcon, 80)}
          {control("Back", ArrowLeft01Icon, 114)}
          {control("Forward", ArrowRight01Icon, 148, { disabled: true })}
          <span className="absolute top-[18px] left-[188px] text-sm text-muted-foreground">The Fish That Ate the Whale</span>
        </div>
      </div>
    </section>
  )
}

// The paragraph of the screenshot (2026-12-08), as the book has it: its author's note, not yet placed in the translation,
// quotes the source's words "This made him a hero in Costa Rica" (the book has no numbers in its text: its notes name a
// page and quote). Two notes before it in the chapter, so that it is the third, as it was.
const KEITH_SOURCE = "Halfway through the second summer, Henry Keith was not feeling well. Feverish, hot to the touch. And his eyes—my God, his eyes! Yellow fever. Minor told his brother to go home to Brooklyn, recover, then return. But less than a month later, Henry was back in Puerto Limón. Soon after that, he was dead. Minor moved into his brother’s tent and carried on. He sent for his little brother Charlie, as he had been sent for. When that brother died, he sent for his youngest brother, John. When John died, he continued alone. This made him a hero in Costa Rica, a man whose commitment could not be questioned, who fed his own brothers to the jungle."
const KEITH_TARGET = "이듬해 여름이 반쯤 지났을 무렵, 헨리 키스는 몸이 좋지 않았다. 열이 오르고, 몸이 불덩이 같았다. 그리고 그 눈. 맙소사, 그 눈! 황열병이었다. 마이너는 형에게 브루클린 집에 가서 몸을 추스른 다음 돌아오라고 했다. 그런데 헨리는 한 달도 안 되어 푸에르토리몬에 돌아와 있었다. 그리고 얼마 안 가 죽었다. 마이너는 형의 천막으로 거처를 옮겨 일을 이어 갔다. 형이 자신을 불렀듯, 이번에는 동생 찰리를 불러들였다. 찰리가 죽자 막냇동생 존을 불렀다. 존마저 죽자 혼자서 버텼다. 이 일로 그는 코스타리카에서 영웅이 되었다. 누구도 그 헌신을 의심할 수 없는 사람, 제 형제들을 정글의 먹이로 내준 사람이었다."
const asDoc = (text: string): Doc => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })
const authorNote = (id: number, segmentId: number, source: string, words: string): Note => {
  const at = source.indexOf(words)
  return { id, segmentId, kind: "author", sourceAnchor: makeAnchor(source, at, at + words.length), targetAnchor: null, bodySource: "See Stewart, Keith and Costa Rica; also, “Minor C. Keith Dies.”", body: null, linked: true, page: null, quote: words }
}

/** Where an author's note is, as the translation's rows draw it (segment-row.tsx): in the source, the words the book's
 *  notes quote shaded in the notes' tint, the number after them; in the translation the same — once it is placed there,
 *  on the words it was placed at; before, its number faint at the end. */
function NotesInSource() {
  const quoted = "This made him a hero in Costa Rica"
  const placedAt = "코스타리카에서 영웅이 되었다"
  const at = KEITH_TARGET.indexOf(placedAt)
  const rows = [
    { title: "Not placed in the translation", targetAnchor: null },
    { title: "Placed at the words chosen in the translation", targetAnchor: makeAnchor(KEITH_TARGET, at, at + placedAt.length) },
  ]
  return (
    <div className="flex max-w-6xl flex-col gap-8">
      {rows.map(({ title, targetAnchor }) => {
        const laid = notesOf(
          [{ id: 1, target: null }, { id: 139, source: asDoc(KEITH_SOURCE), target: asDoc(KEITH_TARGET) }],
          [authorNote(1, 1, "a b", "a"), authorNote(2, 1, "a b", "b"), { ...authorNote(24, 139, KEITH_SOURCE, quoted), targetAnchor }],
        ).get(139)!
        const marks = (m: NoteMark[]) => <NoteMarks marks={m} />
        const shade = (words: ReactNode, tints: string[]) => <TintedWords tints={tints}>{words}</TintedWords>
        return (
          <section key={title} className="flex flex-col gap-2">
            <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
            <article className="grid grid-cols-[minmax(0,var(--measure))_0.375rem_minmax(0,var(--measure))] justify-center gap-x-4 rounded-xl border bg-background p-4">
              <div data-side="source" lang="en" className="reading flex min-w-0 flex-col gap-2">
                <DocText doc={asDoc(KEITH_SOURCE)} shades={laid.sourcePlaces.map((place) => ({ ...place, tint: "note" }))} shade={shade} points={laid.sourcePlaces.map((place) => ({ at: place.end, value: place.value }))} point={marks} />
              </div>
              <span className="mt-2 size-1.5 rounded-full bg-muted-foreground/40" />
              <div data-side="target" lang="ko" className="reading flex min-w-0 flex-col gap-2">
                <DocText doc={asDoc(KEITH_TARGET)} shades={laid.targetPlaces.map((place) => ({ ...place, tint: "note" }))} shade={shade} points={laid.points} point={marks} />
              </div>
            </article>
          </section>
        )
      })}
    </div>
  )
}

/** A memo of the screenshot's paragraph, on `words` of `side` (none: on words gone). */
const keithMemo = (id: number, side: Memo["side"], words: string | null, more: Partial<Memo>): Memo => {
  const text = side === "source" ? KEITH_SOURCE : KEITH_TARGET
  const at = words ? text.indexOf(words) : -1
  return { id, segmentId: 139, side, anchor: words ? makeAnchor(text, at, at + words.length) : makeAnchor("없어진 말", 0, 3), body: "", kind: "meaning", external: true, done: false, author: "translator", createdAt: "2026-12-10 00:00:00", ...more }
}

/** Translation memos (docs/understanding.md §2.2) as the translation's rows will draw them: the words each is on shaded in
 *  the memos' tint (fainter once done), a note's and a memo's together where they meet; under the paragraph those on no
 *  words; the popover a memo's words open, with each memo in a state it can be in; and the bar's Memo, closed and written
 *  in. */
function Memos() {
  const quoted = "This made him a hero in Costa Rica"
  const placedAt = "코스타리카에서 영웅이 되었다"
  const at = KEITH_TARGET.indexOf(placedAt)
  const notes = notesOf(
    [{ id: 1, target: null }, { id: 139, source: asDoc(KEITH_SOURCE), target: asDoc(KEITH_TARGET) }],
    [authorNote(1, 1, "a b", "a"), authorNote(2, 1, "a b", "b"), { ...authorNote(24, 139, KEITH_SOURCE, quoted), targetAnchor: makeAnchor(KEITH_TARGET, at, at + placedAt.length) }],
  ).get(139)!
  const memos = memosOf([{ id: 139, source: asDoc(KEITH_SOURCE), target: asDoc(KEITH_TARGET) }], [
    keithMemo(1, "source", "he sent for his youngest brother, John", { kind: "meaning", body: "‘youngest’가 막내인지, 남은 형제 중 가장 어린 것인지 원문만으로는 알 수 없음. 앞 장의 가계도로 확인 필요." }),
    keithMemo(2, "source", "a hero in Costa Rica", { kind: "fact", body: "영웅이 된 시점을 다른 기록은 철도 완공(1890) 뒤로 본다. 책과 다름.", done: true }),
    keithMemo(3, "target", "정글의 먹이로 내준", { kind: "wording", body: "‘fed … to the jungle’을 살려 직역에 가깝게 둠. 너무 거칠면 ‘정글에 바친’도 후보.", external: false }),
    keithMemo(4, "target", null, { kind: null, body: "이 단락 다시 읽기", external: false }),
  ]).get(139)!
  const shade = (words: ReactNode, tints: string[]) => <TintedWords tints={tints}>{words}</TintedWords>
  const marks = (m: NoteMark[]) => <NoteMarks marks={m} />
  const bar = "flex w-fit items-center gap-1 rounded-full bg-popover p-1 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/5 dark:ring-foreground/10"
  return (
    <div className="flex max-w-6xl flex-col gap-8">
      <section className="flex flex-col gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">A paragraph with its memos: on the source and the translation, one where a note is too</h3>
        <article className="grid grid-cols-[minmax(0,var(--measure))_0.375rem_minmax(0,var(--measure))] justify-center gap-x-4 rounded-xl border bg-background p-4">
          <div data-side="source" lang="en" className="reading flex min-w-0 flex-col gap-2">
            <DocText doc={asDoc(KEITH_SOURCE)} shades={[...notes.sourcePlaces.map((place) => ({ ...place, tint: "note" })), ...memos.source]} shade={shade} points={notes.sourcePlaces.map((place) => ({ at: place.end, value: place.value }))} point={marks} />
          </div>
          <span className="mt-2 size-1.5 rounded-full bg-muted-foreground/40" />
          <div className="flex min-w-0 flex-col gap-2">
            <div data-side="target" lang="ko" className="reading flex min-w-0 flex-col gap-2">
              <DocText doc={asDoc(KEITH_TARGET)} shades={[...notes.targetPlaces.map((place) => ({ ...place, tint: "note" })), ...memos.target]} shade={shade} points={notes.points} point={marks} />
            </div>
            <MemoList memos={memos.memos.filter((m) => m.at === null)} onChanged={() => {}} />
          </div>
        </article>
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">The popover a memo&apos;s words open: one memo, and two, as words that two memos are on open them</h3>
        <div className="flex flex-wrap items-start gap-6 rounded-xl border bg-muted/40 p-6">
          {[memos.memos.slice(2, 3), memos.memos.slice(0, 2)].map((shown, i) => (
            <div key={i} className="flex w-96 flex-col gap-4 rounded-3xl bg-popover p-4 text-sm text-popover-foreground shadow-lg ring-1 ring-foreground/5 dark:ring-foreground/10">
              <MemosOpen memos={shown} onChanged={() => {}} />
            </div>
          ))}
        </div>
      </section>
      <section className="flex flex-col gap-2">
        <h3 className="text-xs font-medium text-muted-foreground">The bar over words chosen: in a translation, in a source, and its Memo written in</h3>
        <div className="flex flex-wrap items-start gap-6 rounded-xl border bg-muted/40 p-6">
          <div className={bar}>
            <Button variant="ghost" size="xs" className="rounded-full"><HugeiconsIcon icon={NoteAddIcon} strokeWidth={2} data-icon="inline-start" />Translator&apos;s note</Button>
            <Button variant="ghost" size="xs" className="rounded-full"><HugeiconsIcon icon={PinIcon} strokeWidth={2} data-icon="inline-start" />Place note 3</Button>
            <Button variant="ghost" size="xs" className="rounded-full"><HugeiconsIcon icon={CommentAdd01Icon} strokeWidth={2} data-icon="inline-start" />Memo</Button>
          </div>
          <div className={bar}>
            <Button variant="ghost" size="xs" className="rounded-full"><HugeiconsIcon icon={BookOpen01Icon} strokeWidth={2} data-icon="inline-start" />Add to glossary</Button>
            <Button variant="ghost" size="xs" className="rounded-full"><HugeiconsIcon icon={CommentAdd01Icon} strokeWidth={2} data-icon="inline-start" />Memo</Button>
          </div>
          <div className={`${bar} has-[textarea]:rounded-3xl`}>
            <MemoForm onAdd={() => {}} onCancel={() => {}} />
          </div>
        </div>
      </section>
    </div>
  )
}

export function Gallery() {
  const { theme, setTheme } = useTheme()
  const [tab, setTab] = useState<"pieces" | "recordings" | "chat" | "sidebar" | "notes" | "memos">("pieces")
  const dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches)
  return (
    <div className="flex min-h-svh flex-col gap-6 bg-muted/40 p-6">
      <header className="flex items-center gap-2">
        <h1 className="mr-4 font-medium">Assistant panel gallery</h1>
        <Button size="sm" variant={tab === "pieces" ? "secondary" : "ghost"} onClick={() => setTab("pieces")}>Pieces</Button>
        <Button size="sm" variant={tab === "recordings" ? "secondary" : "ghost"} onClick={() => setTab("recordings")}>Recordings</Button>
        <Button size="sm" variant={tab === "chat" ? "secondary" : "ghost"} onClick={() => setTab("chat")}>Chat page</Button>
        <Button size="sm" variant={tab === "sidebar" ? "secondary" : "ghost"} onClick={() => setTab("sidebar")}>Sidebar</Button>
        <Button size="sm" variant={tab === "notes" ? "secondary" : "ghost"} onClick={() => setTab("notes")}>Notes</Button>
        <Button size="sm" variant={tab === "memos" ? "secondary" : "ghost"} onClick={() => setTab("memos")}>Memos</Button>
        <Button size="icon-sm" variant="ghost" className="ml-auto" aria-label="Dark or light" onClick={() => setTheme(dark ? "light" : "dark")}>
          <HugeiconsIcon icon={dark ? Sun03Icon : Moon02Icon} strokeWidth={2} />
        </Button>
      </header>
      {tab === "pieces" ? <Pieces /> : tab === "recordings" ? <Recordings /> : tab === "chat" ? <ChatPage /> : tab === "notes" ? <NotesInSource /> : tab === "memos" ? <Memos /> : <SidebarAlign />}
    </div>
  )
}
