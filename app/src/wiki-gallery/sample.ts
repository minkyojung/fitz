import type { Wiki } from "@/components/wiki/types"

// An invented wiki, so that the gallery shows something with no book at hand: the book's own words are never kept in
// the repository (docs/assistant.md). The names, dates and sources here are all made up.
export const SAMPLE: Wiki = {
  entries: [
    { id: "vey", kind: "person", name: "할런 베이", names: ["Harlan Vey", "Vey"], summary: "포트 셀레스트 출신의 얼음 상인. 매리골드호로 얼음을 실어 나르다 옴과 노스라인 아이스를 세웠다." },
    { id: "orme", kind: "person", name: "토비아스 옴", names: ["Tobias Orme", "Orme"], summary: "베이의 동업자. 뱃사람 출신으로, 노스라인 아이스의 사장을 지냈다." },
    { id: "northline", kind: "org", name: "노스라인 아이스", names: ["Northline Ice Company", "Northline"], summary: "베이와 옴이 세운 얼음 회사. '따뜻한 겨울'에 무너질 뻔했다." },
    { id: "celeste", kind: "place", name: "포트 셀레스트", names: ["Port Celeste"] },
    { id: "marigold", kind: "other", name: "매리골드호", names: ["Marigold"] },
    { id: "warm-winter", kind: "event", name: "따뜻한 겨울", names: ["the Warm Winter"] },
  ],
  facts: [
    { id: "a1", text: "베이는 1851년 포트 셀레스트에서 태어났다.", date: "1851", tags: [], chapter: 1, entryIds: ["vey", "celeste"],
      evidence: [{ kind: "book", segmentId: 12, quote: "born in Port Celeste in 1851" }] },
    { id: "a2", text: "베이는 1874년 얼음 운반선 매리골드호를 샀다.", date: "1874-05", tags: [], chapter: 1, entryIds: ["vey", "marigold"],
      evidence: [{ kind: "book", segmentId: 14, quote: "bought the Marigold in May 1874" }] },
    { id: "a3", text: "베이와 옴은 1880년 노스라인 아이스를 세웠다.", date: "1880", tags: ["differs"], chapter: 2, entryIds: ["vey", "orme", "northline"],
      evidence: [{ kind: "book", segmentId: 21, quote: "founded Northline in 1880" }, { kind: "source", sourceId: "s-register", quote: "Northline Ice Company, incorporated 1882" }] },
    { id: "a4", text: "1889년 '따뜻한 겨울'에 얼음이 얼지 않아 노스라인은 파산할 뻔했다.", date: "1889", tags: [], chapter: 2, entryIds: ["warm-winter", "northline"],
      evidence: [{ kind: "book", segmentId: 30, quote: "the Warm Winter of 1889" }] },
    { id: "a5", text: "저자는 노스라인이 냉장고의 시대를 앞당겼다고 본다.", tags: ["author-view"], chapter: 3, entryIds: ["northline"],
      evidence: [{ kind: "book", segmentId: 41, quote: "hastened the age of the icebox" }] },
    { id: "a6", text: "1만 2,000톤은 약 1만 900미터톤이다.", tags: ["conversion"], chapter: 1, entryIds: ["marigold"],
      evidence: [{ kind: "book", segmentId: 15, quote: "twelve thousand tons" }, { kind: "calc", text: "12,000 short tons × 0.9072 = 10,886 metric tons" }] },
    { id: "a7", text: "옴의 말은 뱃사람 사투리로 옮긴다.", tags: ["memo"], chapter: 2, entryIds: ["orme"],
      evidence: [{ kind: "book", segmentId: 22, quote: "Ain’t no ice in hell" }] },
  ],
  sources: [
    { id: "s-register", tier: 1, title: "Register of Corporations, 1882", publisher: "State Archive (invented)", url: "https://example.org/register-1882" },
    { id: "s-history", tier: 2, title: "Cold Trade: A History of Ice", publisher: "University Press (invented)", url: "https://example.org/cold-trade" },
    { id: "s-blog", tier: 3, title: "Harlan Vey", publisher: "An encyclopedia (invented)", url: "https://example.org/harlan-vey", citesThisBook: true },
  ],
  inbox: [
    { id: "i1", kind: "fact", fact: { id: "n1", text: "옴은 1902년 노스라인 사장 자리에서 물러났다.", date: "1902", tags: [], chapter: 3, entryIds: ["orme", "northline"],
      evidence: [{ kind: "book", segmentId: 52, quote: "Orme stepped down in 1902" }] } },
    { id: "i2", kind: "source", factId: "a2", sourceId: "s-history", quote: "Vey acquired the schooner Marigold in the spring of 1874",
      reading: "책과 같다: 1874년 봄." },
    { id: "i3", kind: "source", factId: "a4", sourceId: "s-blog", quote: "the mild winter of 1889 nearly ruined Northline",
      reading: "이 항목의 출처가 이 책이라 근거가 되지 못한다." },
  ],
}
