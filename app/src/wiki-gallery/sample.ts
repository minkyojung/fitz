import type { Wiki } from "@/components/wiki/types"

// An invented wiki, so that the gallery shows something with no book at hand: the book's own words are never kept in
// the repository (docs/assistant.md). The names, dates and sources here are all made up.
export const SAMPLE: Wiki = {
  entries: [
    { id: 1, kind: "person", name: "할런 베이", names: ["Harlan Vey", "Vey"], summary: "포트 셀레스트 출신의 얼음 상인. 매리골드호로 얼음을 실어 나르다 옴과 노스라인 아이스를 세웠다." },
    { id: 2, kind: "person", name: "토비아스 옴", names: ["Tobias Orme", "Orme"], summary: "베이의 동업자. 뱃사람 출신으로, 노스라인 아이스의 사장을 지냈다." },
    { id: 3, kind: "org", name: "노스라인 아이스", names: ["Northline Ice Company", "Northline"], summary: "베이와 옴이 세운 얼음 회사. '따뜻한 겨울'에 무너질 뻔했다." },
    { id: 4, kind: "place", name: "포트 셀레스트", names: ["Port Celeste"] },
    { id: 5, kind: "other", name: "매리골드호", names: ["Marigold"] },
    { id: 6, kind: "event", name: "따뜻한 겨울", names: ["the Warm Winter"] },
  ],
  facts: [
    { id: 1, text: "베이는 1851년 포트 셀레스트에서 태어났다.", date: "1851", tags: [], chapter: 1, entryIds: [1, 4],
      evidence: [{ kind: "book", segmentId: 12, quote: "born in Port Celeste in 1851" }] },
    { id: 2, text: "베이는 1874년 얼음 운반선 매리골드호를 샀다.", date: "1874-05", tags: [], chapter: 1, entryIds: [1, 5],
      evidence: [{ kind: "book", segmentId: 14, quote: "bought the Marigold in May 1874" }] },
    { id: 3, text: "베이와 옴은 1880년 노스라인 아이스를 세웠다.", date: "1880", tags: ["differs"], chapter: 2, entryIds: [1, 2, 3],
      evidence: [{ kind: "book", segmentId: 21, quote: "founded Northline in 1880" }, { kind: "source", sourceId: 1, quote: "Northline Ice Company, incorporated 1882" }] },
    { id: 4, text: "1889년 '따뜻한 겨울'에 얼음이 얼지 않아 노스라인은 파산할 뻔했다.", date: "1889", tags: [], chapter: 2, entryIds: [6, 3],
      evidence: [{ kind: "book", segmentId: 30, quote: "the Warm Winter of 1889" }] },
    { id: 5, text: "저자는 노스라인이 냉장고의 시대를 앞당겼다고 본다.", tags: ["author-view"], chapter: 3, entryIds: [3],
      evidence: [{ kind: "book", segmentId: 41, quote: "hastened the age of the icebox" }] },
    { id: 6, text: "1만 2,000톤은 약 1만 900미터톤이다.", tags: ["conversion"], chapter: 1, entryIds: [5],
      evidence: [{ kind: "book", segmentId: 15, quote: "twelve thousand tons" }, { kind: "calc", text: "12,000 short tons × 0.9072 = 10,886 metric tons" }] },
    { id: 7, text: "옴의 말은 뱃사람 사투리로 옮긴다.", tags: ["memo"], chapter: 2, entryIds: [2],
      evidence: [{ kind: "book", segmentId: 22, quote: "Ain’t no ice in hell" }] },
  ],
  sources: [
    { id: 1, tier: 1, title: "Register of Corporations, 1882", publisher: "State Archive (invented)", url: "https://example.org/register-1882" },
    { id: 2, tier: 2, title: "Cold Trade: A History of Ice", publisher: "University Press (invented)", url: "https://example.org/cold-trade" },
    { id: 3, tier: 3, title: "Harlan Vey", publisher: "An encyclopedia (invented)", url: "https://example.org/harlan-vey", citesThisBook: true },
  ],
  inbox: [
    { id: 1, kind: "fact", fact: { id: 8, text: "옴은 1902년 노스라인 사장 자리에서 물러났다.", date: "1902", tags: [], chapter: 3, entryIds: [2, 3],
      evidence: [{ kind: "book", segmentId: 52, quote: "Orme stepped down in 1902" }] } },
    { id: 2, kind: "source", factId: 2, sourceId: 2, quote: "Vey acquired the schooner Marigold in the spring of 1874",
      reading: "책과 같다: 1874년 봄." },
    { id: 3, kind: "source", factId: 4, sourceId: 3, quote: "the mild winter of 1889 nearly ruined Northline",
      reading: "이 항목의 출처가 이 책이라 근거가 되지 못한다." },
  ],
}
