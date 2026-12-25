// An invented book for the gallery: none of it is the translator's book. Three chapters, the paragraphs issues are
// about, and the issues as the list would read them (docs/issues.md §1).
import type { Issue } from "@/components/issues/types"

export const CHAPTERS = [
  { id: 1, title: "1: The Harbor" },
  { id: 2, title: "2: The Ledger" },
  { id: 3, title: "3: The Inspector" },
]

const P = (chapterId: number, source: string, target: string | null, was?: string) => ({ chapterId, source, target, was })
export const PARAGRAPHS: Record<number, { chapterId: number; source: string; target: string | null; was?: string }> = {
  2: P(1, "The harbor woke before the town did.", "항구는 마을보다 먼저 깼다."),
  4: P(1, "By five the lamps along the quay were already out.", "다섯 시면 부두를 따라 늘어선 등불은 이미 꺼져 있었다."),
  5: P(1, "The boats came in one at a time, low in the water.", "배들은 물에 깊이 잠긴 채 한 척씩 들어왔다."),
  7: P(1, "The men called the harbor master El Viejo, though he was not yet forty.", "사내들은 항만장을 엘 비에호라 불렀는데, 그는 아직 마흔도 되지 않았다."),
  9: P(1, "The tide tables were kept in a tin box under the scales.", "조석표는 저울 아래 양철 상자에 보관되어 있었다.", "The tide tables were kept in a tin under the scales."),
  12: P(1, "Nobody remembered who had first weighed the fish there.", "누가 처음 그곳에서 생선의 무게를 달았는지 기억하는 사람은 없었다.", "Nobody remembered who first weighed fish there."),
  14: P(1, "The scales were older than the pier they stood on.", "저울은 그것이 놓인 잔교보다 오래되었다."),
  16: P(1, "By noon El Viejo had gone up from the quay to the office.", "정오가 되면 영감은 부두에서 사무실로 올라가 있었다."),
  21: P(2, "Mara kept the ledger. It was not a job anyone had given her.", "마라는 장부를 맡았다. 누가 맡긴 일은 아니었다."),
  23: P(2, "A crate counted twice, a name spelled three different ways.", "두 번 센 상자 하나, 세 가지로 적힌 이름 하나."),
  24: P(2, "She corrected none of it. She only wrote down what she was told.", "그녀는 아무것도 고치지 않았다. 들은 대로 적을 뿐이었다."),
  26: P(2, "In the winter of 1911 the ledger ran to four hundred pages.", "1911년 겨울 장부는 사백 쪽에 이르렀다."),
  28: P(2, "She wrote in pencil, so that the damp would not carry the ink away.", "그녀는 습기에 잉크가 번지지 않도록 연필로 썼다.", "She wrote in pencil, for the damp."),
  30: P(2, "The pages swelled and the binding gave.", "종이는 부풀었고 제본은 풀렸다."),
  31: P(2, "But it was the only record there was, and so it became, in time, the truth.", "그러나 남은 기록은 그것뿐이었고, 그래서 시간이 지나자 그것이 진실이 되었다."),
  40: P(3, "When the inspector finally came, he asked to see the books.", "검사관이 마침내 왔을 때, 그는 장부를 보자고 했다."),
  42: P(3, "The inspector had been a customs clerk in Veracruz.", "감독관은 베라크루스에서 세관 서기로 일한 적이 있었다."),
  44: P(3, "She handed him the ledger without a word and went back to the scales.", "그녀는 말없이 장부를 건네고 저울로 돌아갔다."),
  45: P(3, "The men on the quay had stopped working to watch.", "부두의 사내들은 일손을 멈추고 지켜보았다."),
  47: P(3, "He read it standing, as a man reads a letter he has been dreading.", null),
  49: P(3, "Once he turned back a page, and then went on.", null),
  51: P(3, "The company's agent, a man named Hale, waited outside.", "회사의 대리인인 헤일이라는 사내가 밖에서 기다렸다."),
  53: P(3, "The inspector closed the ledger and asked for a chair.", "감찰관은 장부를 덮고 의자를 청했다."),
}

/** The book's terms, as its glossary has them. */
export const GLOSSARY = [
  { term: "quay", translation: "부두" },
  { term: "harbor master", translation: "항만장" },
  { term: "ledger", translation: "장부" },
  { term: "scales", translation: "저울" },
  { term: "inspector", translation: "감찰관" },
]

/** What a paragraph's translation was before, where its source has changed since. */
export const EARLIER: Record<number, { at: string; target: string }[]> = {
  9: [{ at: "2026-11-18", target: "조석표는 저울 밑 깡통에 들어 있었다." }],
  12: [{ at: "2026-11-18", target: "누가 처음 거기서 생선을 달았는지 아무도 기억하지 못했다." }],
  28: [{ at: "2026-11-21", target: "그녀는 습기 때문에 연필로 썼다." }],
}

const open = (key: string, kind: Issue["kind"], chapterId: number, segmentId: number, title: string, at: string, more: Partial<Issue> = {}): Issue => ({ key, kind, chapterId, segmentId, title, at, state: "open", ...more })
const closed = (issue: Issue, why: NonNullable<Issue["closed"]>): Issue => ({ ...issue, state: "closed", closed: why })

export const ISSUES: Issue[] = [
  open("memo:6", "memo", 1, 4, "가스등이었는지 확인: 1912년 전이면 가스등이다", "2026-12-11", { memoKind: "fact", external: false, quote: "등불", words: "lamps" }),
  open("memo:7", "memo", 1, 7, "El Viejo를 엘 비에호로 둘지, 영감으로 옮길지", "2026-12-12", { memoKind: "wording", external: true, quote: "엘 비에호", words: "El Viejo" }),
  open("source:9", "source", 1, 9, "a tin → a tin box", "2026-12-03"),
  open("source:12", "source", 1, 12, "who first → who had first · fish → the fish", "2026-12-03"),
  closed(open("memo:3", "memo", 1, 4, "quay는 부두로 통일한다. 선창은 쓰지 않는다", "2026-12-08", { memoKind: "wording", external: false, quote: "부두" }), "done"),
  open("memo:9", "memo", 2, 21, "kept the ledger: 맡았다인지 적었다인지. 뒤 문장과 이어 읽으면 맡았다", "2026-12-14", { memoKind: "meaning", external: false, quote: "맡았다", words: "ledger" }),
  open("note:37", "note", 2, 23, "Author's note 37 has no place: “a name spelled three different ways”", "2026-12-03"),
  open("memo:11", "memo", 2, 26, "저자는 1911년이라 하고, 3장은 1912년이라 한다. 편집자에게 묻기", "2026-12-15", { memoKind: "fact", external: true, quote: "1911년", words: "1911" }),
  open("source:28", "source", 2, 28, "for the damp → so that the damp would not carry the ink away", "2026-12-03"),
  closed(open("memo:5", "memo", 2, 31, "the truth는 진실로 둔다. 사실로 옮기면 뒤의 반어가 죽는다", "2026-12-09", { memoKind: "meaning", external: true, quote: "진실" }), "done"),
  closed(open("source:31", "source", 2, 31, "The source changed since this was translated", "2026-12-03"), "seen"),
  open("check:40:term:inspector", "check", 3, 40, "inspector: the translation has none of 감찰관", "2026-12-20", { quote: "inspector", words: "inspector" }),
  open("check:42:term:inspector", "check", 3, 42, "inspector: the translation has none of 감찰관", "2026-12-20", { quote: "inspector", words: "inspector" }),
  open("memo:14", "memo", 3, 44, "went back to the scales: 저울로 돌아갔다가 너무 건조한가", "2026-12-18", { memoKind: "wording", external: false, quote: "저울로 돌아갔다", words: "scales" }),
  open("note:41", "note", 3, 47, "Author's note 41 has no place: “a letter he has been dreading”", "2026-12-03"),
  closed(open("check:51:term:agent", "check", 3, 51, "agent: the translation has none of 중개인", "2026-12-19", { quote: "agent", words: "agent" }), "kept"),
  closed(open("memo:2", "memo", 3, 40, "the books는 장부로 옮긴다. 책이 아니다", "2026-12-07", { memoKind: "meaning", external: false, quote: "장부" }), "done"),
]
