// What Claude can do with the book: the fitz tools, served to Claude Code from inside this process (an SDK MCP server).
// Reads go through the reader, writes through the command layer — there is no other way in (docs/assistant.md §1).
// Only text leaves: nothing here returns a page image, the PDF's path, or where a paragraph lies on the scan.
import { createSdkMcpServer, tool } from "@anthropic-ai/claude-agent-sdk"
import { z } from "zod"

import { RequestError, type BookReader } from "../book.ts"

/** Characters of source and translation one read may return. A tool result past Claude Code's own limit (25k tokens)
 *  is moved to a file Claude cannot open here, so a long read stops and says how to go on. */
export const READ_BUDGET = 20_000

export const READ_TOOL_NAMES = ["book", "read"] as const
/** The names as Claude Code knows them. */
export const READ_TOOLS = READ_TOOL_NAMES.map((name) => `mcp__fitz__${name}`)

export function bookOverview(book: BookReader) {
  const { title, author } = book.getBook()
  return {
    title,
    author,
    chapters: book.listChapters().map((c) => ({ id: c.id, idx: c.idx, title: c.title, startPage: c.startPage, paragraphs: c.segmentCount, translated: c.translatedCount })),
  }
}

export interface ReadArgs {
  ids?: number[]
  chapterId?: number
  around?: number
  from?: number
}

/** Paragraphs: exactly one of `ids` / `chapterId`. `around` widens a single id to its neighbours in the chapter;
 *  `from` continues a chapter at that idx. Stops at READ_BUDGET and returns `next`, the arguments that go on. */
export function readParagraphs(book: BookReader, { ids, chapterId, around, from }: ReadArgs) {
  if ((ids === undefined) === (chapterId === undefined)) throw new RequestError(400, "give either ids or chapterId")
  if (around !== undefined && ids?.length !== 1) throw new RequestError(400, "around needs exactly one id")
  if (from !== undefined && chapterId === undefined) throw new RequestError(400, "from goes with chapterId")
  let rows
  if (chapterId !== undefined) {
    rows = book.listSegments(chapterId).filter((s) => s.idx >= (from ?? 0))
  } else {
    rows = book.getSegments(ids!)
    if (around !== undefined) {
      const centre = rows[0]!
      rows = book.listSegments(centre.chapterId).filter((s) => Math.abs(s.idx - centre.idx) <= around)
    }
  }
  const segments = []
  let used = 0
  for (const [i, s] of rows.entries()) {
    const size = s.sourceText.length + (s.targetText?.length ?? 0)
    if (segments.length && used + size > READ_BUDGET) {
      const rest = rows.slice(i)
      return { segments, next: chapterId !== undefined ? { chapterId, from: rest[0]!.idx } : { ids: rest.map((r) => r.id) } }
    }
    // the text and what a write must know of it; "" for no translation yet
    segments.push({ id: s.id, chapterId: s.chapterId, idx: s.idx, kind: s.kind, pageStart: s.pageStart, pageEnd: s.pageEnd, status: s.status, version: s.version, sourceText: s.sourceText, targetText: s.targetText ?? "" })
    used += size
  }
  return { segments }
}

/** A tool's answer: as text for the model, and as it is for whoever reads the stream. */
const result = (data: Record<string, unknown>) => ({ content: [{ type: "text" as const, text: JSON.stringify(data) }], structuredContent: data })
/** What went wrong, said to Claude as the tool's error: it can read again, or say so. */
const failed = (e: unknown) => ({ content: [{ type: "text" as const, text: e instanceof Error ? e.message : String(e) }], isError: true })
const answer = (make: () => Record<string, unknown>) => async () => {
  try {
    return result(make())
  } catch (e) {
    if (e instanceof RequestError) return failed(e)
    throw e
  }
}
// read tools never change anything; alwaysLoad keeps them in the prompt, so Claude does not have to look them up first
const READ_ONLY = { annotations: { readOnlyHint: true }, alwaysLoad: true }

export function fitzServer({ book }: { book: BookReader }) {
  return createSdkMcpServer({
    name: "fitz",
    version: "1",
    tools: [
      tool("book", "The book being translated: its title and author, and its chapters in order with how many paragraphs each has and how many are translated.", {}, answer(() => bookOverview(book)), READ_ONLY),
      tool(
        "read",
        "Read paragraphs: the English source, the Korean translation so far (empty if none), its status, and its version. " +
          "Give `ids`, or `chapterId` for a whole chapter. With one id, `around: n` adds n paragraphs before and after it in the same chapter. " +
          "Long reads stop part way and return `next`: call read again with exactly those arguments to continue.",
        {
          ids: z.array(z.number().int()).min(1).max(200).optional().describe("Paragraph ids, returned in book order"),
          chapterId: z.number().int().optional().describe("Read a chapter's paragraphs in order"),
          around: z.number().int().min(1).max(10).optional().describe("With exactly one id: paragraphs on each side to include"),
          from: z.number().int().min(0).optional().describe("With chapterId: start at this paragraph idx (as given in `next`)"),
        },
        (args) => answer(() => readParagraphs(book, args))(),
        READ_ONLY,
      ),
    ],
  })
}
