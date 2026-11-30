// A small book for recordings and for tests of the assistant: invented text, so that what is recorded can be kept
// in the repository. Never the real book.
import type { DatabaseSync } from "node:sqlite"

import { newBook } from "../testing.ts"

const paragraph = (text: string) => JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] })

export const FIXTURE_PARAGRAPHS: { kind: string; source: string; target?: string }[] = [
  { kind: "heading", source: "The Harbor", target: "항구" },
  { kind: "paragraph", source: "The harbor woke before the town did. By five the lamps along the quay were already out, and the men who loaded the boats had stopped talking, as they did every morning, to save their breath for the work.", target: "항구는 마을보다 먼저 깨어났다. 다섯 시면 부두를 따라 늘어선 등불은 이미 꺼져 있었고, 배에 짐을 싣는 사내들은 매일 아침 그러듯 일할 숨을 아끼느라 말을 멈춘 뒤였다." },
  { kind: "paragraph", source: "Mara kept the ledger. It was not a job anyone had given her; she had simply begun, one winter, to write down what came in and what went out, and after a while nobody could remember how the harbor had managed without it." },
  { kind: "paragraph", source: "The ledger was wrong in small ways, and she knew it. A crate counted twice, a name spelled three different ways. But it was the only record there was, and so it became, in time, the truth." },
  { kind: "paragraph", source: "When the inspector finally came, he asked to see the books. She handed him the ledger without a word and went back to the scales." },
]

/** The fixture book at `path`, migrated like any book: one chapter, five paragraphs, the first two translated, and a
 *  glossary of one term (in ¶5) whose agreed form is not the one a translator would think of first. */
export const fixtureBook = (path: string) =>
  newBook(path, (db: DatabaseSync) => {
    db.exec("UPDATE book SET title = 'The Ledger', author = 'A. Writer'")
    db.exec("INSERT INTO chapter(id, book_id, idx, title, start_page) VALUES (1, 1, 0, '1: The Harbor', 1)")
    db.exec("INSERT INTO glossary(book_id, term, translation, kind) VALUES (1, 'inspector', '감찰관', 'other')")
    const insert = db.prepare("INSERT INTO segment(id, chapter_id, idx, kind, page_start, page_end, source_doc, source_text, ocr_text, target_doc, target_text, status) VALUES (?, 1, ?, ?, 1, 1, ?, ?, ?, ?, ?, ?)")
    FIXTURE_PARAGRAPHS.forEach((p, i) => insert.run(i + 1, i, p.kind, paragraph(p.source), p.source, p.source, p.target ? paragraph(p.target) : null, p.target ?? null, p.target ? "draft" : "untranslated"))
  })
