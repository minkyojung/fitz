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
| From edits to a model | ML 엔지니어에게 보이는 자리(2026-12-13에 바꿈: 실제 수 넷과 설명 문단을 뺐다). 한 줄 — 수정은 이미 기록되고, 다음에 그 기록을 데이터셋으로 만들어 앱 안에서 로컬 모델을 미세조정한다 — 과 네 줄의 과정, 줄마다 `now`/`next`: **Record**(now) 모든 수정과 누가 했는지, 무엇을 바꿨는지 · **Split**(next) 장 단위로 나눈 train/validation/test · **Train**(next) 번역가 자신의 고침으로 로컬 오픈 웨이트 모델을 미세조정 · **Evaluate**(next) 떼어 둔 장에서 번역가의 최종본과 견주어 점수 |
| Also next | Word 내보내기 · 책의 위키 |

`site/src/page.tsx` 하나가 페이지 전부다. 펼치는 줄은 앱의 `components/ui/collapsible`을 그대로 쓴다(경로 별칭 `@` → `app/src`). 앱의 스타일시트는 가져오지 않는다: 페이지는 앱을 영상으로 보이고, 앱의 조각을 그리지 않는다.

## 3. 영상

`node scripts/site-clips.ts`(ffmpeg와 `pnpm --dir app build`가 필요하다)가 넷을 찍어 `site/public/clips/`에 둔다(mp4와 첫 장면 jpg, 모두 3MB쯤, 저장소에 넣는다). 영상마다 데모 책을 새로 만들고, 진짜 서버가 그 책을 주고, 창 없는 브라우저에서 앱을 테스트가 하듯 조작한다. 조수의 답은 녹음한 것을 되풀이한다(`server/agent/fixtures/demo.made.jsonl`: 모델을 부르지 않는다. `edit`의 녹음을 데모 책 ¶11에 맞게 손으로 고친 것).

| 영상 | 길이 | 무엇을 하나 |
|---|---|---|
| translate | 10초 | 빈 ¶12의 번역 칸을 눌러 첫 두 문장을 쓰고 떠난다 |
| ask | 8초 | 옆 패널에 묻는다 → ¶11을 읽고 한 문장을 짚는다 → 허락 카드(이전 → 이후) → Allow → 문단이 바뀐다 |
| annotate | 6초 | 원문의 주석 구절을 보고, 번역문의 "스프링 폴로"를 끌어 골라 Place note 2 |
| decide | 9초 | 번역문의 말을 골라 Memo를 쓰고, ⌃⌘3으로 Wording, 추가 → 칠해진 말과 문단 아래의 메모 |

연출한 것은 이것뿐이다(스크립트 머리에도 적었다): 마우스의 자리를 보이는 점(창 없는 브라우저에는 찍힐 커서가 없다), 찍기 전에 접은 사이드바, 그리고 ask에서 입력창의 안내를 "Message the agent"로 바꾸고 모델 단추를 숨긴 것(페이지는 모델의 이름을 쓰지 않는다). 나머지는 앱 그대로다.

페이지에서는 줄을 펼쳤을 때만 영상을 받아 돌린다(`preload="none"`, 그때까지는 첫 장면).

## 4. 남은 것

- 올리기: 호스팅과 연락처는 사용자가 정한다.
- 영상의 글자 크기: 1280×800으로 찍어 40rem 칼럼에 넣으니 앱의 글이 작다. 더 좁은 창으로 찍으면 커진다(정하지 않음).

## 5. 그만둔 것의 자리

Remotion으로 만든 영상 패키지(`video/`: 앱의 실제 컴포넌트를 장면에 올린 스틸 12장, 움직임은 붙이지 않음)는 지웠다. 되살리려면 `606fcd4`(스틸)와 `e25a0fa`(이름을 agent로)를 본다. 훈련 데이터의 조사와 근거는 `docs/training-data.md`에 그대로 있다.
