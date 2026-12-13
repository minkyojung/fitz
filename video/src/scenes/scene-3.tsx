import { useRef } from "react"

import type { Item } from "@shared/fold.ts"
import type { Ask } from "@shared/live-protocol.ts"

import { AppWindow } from "../app-window"
import { BookRows } from "../book-rows"
import { Camera } from "../camera"
import { ClaudePanel } from "../claude-panel"
import { Cursor } from "../cursor"
import { laidOut, segment } from "../demo-book"
import { useFontsIn } from "../fonts"
import { press, useMeasured } from "../measure"
import { Stage } from "../stage"
import { WHOLE_WINDOW, WINDOW } from "../window-size"

const laid = laidOut(1)

/** The paragraph asked about: ¶11, "The task before Drake was no light one…", and its draft as the book has it. */
const ASKED = segment(11)
const BEFORE = ASKED.targetText!
/** The stiff ending of its fifth sentence — “caused great difficulty and long delays” carried over word for word — and
 *  how Korean would rather tell it: the work kept hitting snags and hardly moved. */
const STIFF = "일은 몹시 어려웠고 오래 늦어졌다."
const BETTER = "일은 번번이 난관에 부딪혔고 좀처럼 진척되지 않았다."
if (!BEFORE.includes(STIFF)) throw new Error("¶11's draft no longer has the sentence scene 3 changes")
const AFTER = BEFORE.replace(STIFF, BETTER)

/** What the translator asks; scene 6 shows it leaving. */
export const QUESTION = "Is there a sentence here that reads stiffly in Korean?"
const ANSWER = "The fifth sentence ends stiffly: “오래 늦어졌다” carries “long delays” over word for word. Korean would rather say how the work went — it kept hitting snags and hardly moved."

/** The conversation as the panel has it while Claude waits for the answer: the question, Claude reading the paragraph,
 *  its two sentences, and its change asked for — a call to edit_translation not yet let through. */
const ITEMS: Item[] = [
  { type: "user", uuid: "u1", text: QUESTION },
  { type: "tool", id: "read-1", name: "mcp__fitz__read", input: { ids: [ASKED.id] }, status: "done", result: {} },
  { type: "text", text: ANSWER },
  { type: "tool", id: "edit-1", name: "mcp__fitz__edit_translation", input: { id: ASKED.id, quote: STIFF, replacement: BETTER, expectVersion: ASKED.version }, status: "running", result: null },
]
const ASKS: Ask[] = [{ toolUseId: "edit-1", tool: "edit_translation", preview: { kind: "translation", segmentId: ASKED.id, before: BEFORE, after: AFTER, status: ASKED.status, demoted: false } }]

/** 3 · An AI that asks before it writes. — Turned toward Claude's panel beside the book: the translator asked about
 *  the paragraph they are in, Claude named one sentence and why, and its change waits on a card — before and after,
 *  word by word — the pointer on Allow, pressing it. */
export function Scene3() {
  const ready = useFontsIn()
  const world = useRef<HTMLDivElement>(null)
  const seen = useMeasured(world, ready, ({ find, box }) => {
    const allow = find("[data-ask] [data-slot=item-actions] > button:last-child")
    press(allow, "translate-y-px bg-primary/80")
    return { allow: box(allow), card: box(find("[data-ask]")), asked: box(find('[data-claude] [data-item="user"]')), panel: box(find("[data-claude]")) }
  })
  // from the question to the card's buttons, as close as the frame holds them
  const span = seen && { top: seen.asked.y, bottom: seen.card.y + seen.card.height }
  return (
    <Stage>
      <Camera world={world} shot={span && seen ? { x: seen.panel.x + 40, y: (span.top + span.bottom) / 2, scale: Math.min(1.3, 980 / (span.bottom - span.top)), rotateY: -14, rotateX: 4 } : WHOLE_WINDOW}>
        <AppWindow width={WINDOW.width} height={WINDOW.height} panel={{ width: 520, content: <ClaudePanel title={QUESTION} status="waiting" items={ITEMS} asks={ASKS} /> }}>
          <BookRows laid={laid} from={ASKED.id} to={ASKED.id + 1} top={0} />
        </AppWindow>
        {seen && <Cursor x={seen.allow.x + seen.allow.width * 0.55} y={seen.allow.y + seen.allow.height * 0.62} />}
      </Camera>
    </Stage>
  )
}
