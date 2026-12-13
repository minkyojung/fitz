# 제품 소개 사이트 — 한 칼럼의 글과 짧은 영상 (2026-12-13)

평가자(면접관·투자자)에게 보일 영어 한 페이지다. 이 저장소의 `site/`에 있다. 만들면서 이 문서를 같은 커밋에서 고친다.

## 1. 방향 (2026-12-13에 바꿈)

처음 계획은 코드로 만든 60초 광고 영상(Remotion)과 카드·탭이 있는 사이트였다. 장면별 스틸까지 만들고 그만두었다: 말하려는 것에 비해 지나쳤다. 지금은 사용자의 포트폴리오와 같은 모양이다 — **좁은 한 칼럼, 글 위주, 제목 아래 점 목록, 펼치는 줄**. 영상은 설명마다 짧게 하나씩만.

| 무엇 | 결정 |
|---|---|
| 모양 | 한 칼럼(40rem), 밝은 바탕 하나(어두운 테마 없음), 조용한 글에 이름만 진하게, 강조색은 하나(앱이 주석에 쓰는 파랑) |
| 글꼴 | Figtree(`@fontsource-variable/figtree`, OFL-1.1) |
| 언어 | 영어만 |
| 조수의 이름 | "the agent". 모델이나 회사의 이름, "Powered by …"를 쓰지 않는다 |
| 영상 | "How it works"의 줄마다 짧은 영상(5–10초, 소리 없음, 되풀이): 데모 책을 연 **실제 앱**을 창 없이 조작해 찍는다. 연출한 그림이 아니다 |
| 데모 책 | Tarbell, *The History of the Standard Oil Company* (1904, 저작권 끝남): `node scripts/demo-book.ts <폴더>`. 실제로 번역 중인 책의 글은 어디에도 넣지 않는다: 수만 쓴다(`scripts/edit-stats.ts`) |
| 저장소 | 이 저장소의 `site/`(pnpm 작업 공간). 저장소는 비공개로 두고, 올릴 때는 `site/`만 빌드한다 |
| 있는 것만 | 만든 것, 설계한 것, 하려는 것을 섞지 않는다("Recorded today" / "Designed, not built yet") |

## 2. 페이지

| 자리 | 내용 |
|---|---|
| 머리 | fitz · "A translator's desk for a whole book, with an agent that asks before it writes." |
| What it is | 점 다섯: 원문과 번역 나란히 · 제안하는 조수, 정하는 번역가 · 주석·용어·이유가 말에 붙어 있음 · 원고는 책상을 떠나지 않음 · 번역가가 번역하며 만듦 |
| How it works | 펼치는 줄 넷, 줄마다 두세 줄의 설명과 영상: **Translate** in place · **Ask** and the agent asks back · **Annotate** where the author put it · **Decide** and keep the reason |
| Every edit is a lesson | 실제 수 넷(`site/src/stats.ts`, 센 날과 함께), 지금 기록되는 것과 설계만 한 것, 권리 |
| Next | Word 내보내기 · 책의 위키 · 책상에서 도는 모델 |

`site/src/page.tsx` 하나가 페이지 전부다. 펼치는 줄은 앱의 `components/ui/collapsible`을 그대로 쓴다(경로 별칭 `@` → `app/src`). 앱의 스타일시트는 가져오지 않는다: 페이지는 앱을 영상으로 보이고, 앱의 조각을 그리지 않는다.

## 3. 남은 것

- 영상 넷을 찍는 스크립트(Playwright, 데모 책, 조수는 녹음한 답)와 사이트에 넣기.
- 올리기: 호스팅과 연락처는 사용자가 정한다.

## 4. 그만둔 것의 자리

Remotion으로 만든 영상 패키지(`video/`: 앱의 실제 컴포넌트를 장면에 올린 스틸 12장, 움직임은 붙이지 않음)는 지웠다. 되살리려면 `606fcd4`(스틸)와 `e25a0fa`(이름을 agent로)를 본다. 훈련 데이터의 조사와 근거는 `docs/training-data.md`에 그대로 있다.
