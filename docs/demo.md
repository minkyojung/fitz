# 데모 영상과 사이트 — 장면표, 카피, 원칙 (2026-12-12, 만들기 전)

평가자(면접관·투자자)에게 보일 영상 하나와 영어 한 페이지 사이트의 설계다. 만드는 방식과 일의 나눔은 계획(2026-12-12 승인)대로: 영상은 코드로(Remotion, 앱의 실제 컴포넌트), 사이트는 앱과 같은 도구로, 이 저장소의 `video/`와 `site/`에. 만들면서 이 문서를 같은 커밋에서 고친다.

## 1. 정해진 것

| 무엇 | 결정 |
|---|---|
| 데모 책 | Ida M. Tarbell, *The History of the Standard Oil Company* (1904). 저자 1944년 사망: 한국·미국 모두 저작권이 끝났다. 글은 Project Gutenberg #60692, 스캔은 archive.org `historyofstandar00tarbuoft`("NOT_IN_COPYRIGHT"). 실제로 번역 중인 책의 글은 영상·사이트·저장소 어디에도 넣지 않는다: 수만 쓴다 |
| 언어 | 화면과 카피는 영어만. 화면 속 책은 영어 원문과 한국어 번역 |
| 영상 | 16:9, 1920×1080, 30fps, 60–90초. 내레이션 없이 카피 글자와 화면. 음악은 사용자가 고른 저작권 없는 음원 |
| 도구 | Remotion 4.0.549(React ≥16.8, Tailwind 4는 `@remotion/tailwind-v4`, 경로 별칭은 `Config.overrideBundlerConfig`). 개인과 직원 3명까지의 회사는 무료, 그보다 크면 회사 라이선스가 든다(remotion.dev/docs/license). 사이트의 움직임은 Motion 15(`motion`, `motion/react`, MIT) |
| 저장소 | `pnpm-workspace.yaml`에 `site`, `video`를 더한다(지금은 `app`뿐). 둘은 앱의 색 변수(`app/src/index.css`)와 컴포넌트를 경로 별칭(`@` → `app/src`, `@shared`, `cn`)으로 가져다 쓴다. 저장소는 비공개로 둔다 |

## 2. 말하려는 것 (한 줄씩)

- 무엇인가: **A translator's desk for a whole book — with an AI that asks before it writes.**
- 왜 다른가: 번역 도구는 문장을 옮긴다. fitz는 책 한 권을 이해하며 옮기는 과정을 담는다: 주석, 용어, 판단의 이유.
- 무엇을 지키나: 원고(PDF와 쪽 이미지)는 기기를 떠나지 않는다. 나가는 것은 글뿐이고, 모두 기록된다.
- 무엇이 쌓이나: 초벌 → 고침 → 이유. 번역가가 일하는 과정이 그대로 전문가의 판단 데이터가 된다.

## 3. 영상 — 장면표

한 문단이 완성되기까지를 따라간다. 장면마다: 큰 카피 한 줄(화면 가운데, 짧게) → 화면(앱의 조각을 가까이서) → 다음으로.

| # | 길이 | 카피 (화면의 글) | 화면 | 움직임 |
|---|---|---|---|---|
| 0 | 3초 | **fitz** · A translator's desk for a whole book. | 빈 바탕에 이름과 한 줄 | 글자가 차례로 선다 |
| 1 | 8초 | A book, side by side. | 장 목록에서 한 장이 열리고, 원문과 번역문이 나란히. 번역된 문단과 빈 문단 | 사이드바에서 장으로, 카메라가 한 문단으로 다가간다 |
| 2 | 10초 | Translate in place. Nothing moves. | 빈 번역 칸을 눌러 한국어가 한 글자씩 쓰인다. 원문의 용어에 밑줄, 용어집의 표기가 번역에 들어감 | 글자가 쓰이는 속도 그대로. 용어 밑줄이 그어진다 |
| 3 | 14초 | An AI that asks before it writes. | 옆의 패널에서 Claude에게 묻는다. 답이 흐르고, 번역을 고치자는 제안이 허락 카드로 뜬다(이전 → 이후). Allow를 누르면 문단이 바뀌고, Undo로 되돌아간다 | 패널이 옆에서 들어온다. 카드가 떠오르고, 바뀐 글자만 빛난다 |
| 4 | 10초 | Every note, where the author put it. | 원문에서 주석이 달린 구절에 파란 바탕과 번호. 번역문의 같은 뜻의 말을 끌어 고르고 Place note — 같은 바탕과 번호가 번역문에 선다 | 원문의 바탕이 번지고, 선이 번역문 쪽으로 건너간다 |
| 5 | 10초 | Keep the reasons, not just the result. | 애매한 구절을 골라 Memo. 종류(Meaning·Fact·Wording)와 External. 구절에 노란 바탕, 문단 아래에 메모. Done이 체크된다 | 막대가 뜨고, 폼이 펴지고, 바탕이 칠해진다 |
| 6 | 8초 | The manuscript never leaves the desk. | 책의 쪽(스캔)은 왼쪽에 머물고, 오른쪽으로 나가는 것은 글 몇 줄뿐. 나간 것마다 한 줄씩 기록(시각·종류·바이트·해시) | 쪽 이미지는 울타리 안에, 글만 선을 넘는다. 기록의 줄이 쌓인다 |
| 7 | 10초 | Every edit is a lesson. | 한 문단의 역사: AI 초벌 → 번역가의 고침 → 이유(메모). 그 묶음이 줄지어 데이터가 된다. 실제 수(번역가의 고침, Claude의 고침, 저장된 판, 메모)가 올라간다 | 세 겹이 포개졌다 펴진다. 수가 센다 |
| 8 | 4초 | **fitz** · Translate the whole book. | 이름과 한 줄, 주소 | 멈춘다 |

합계 약 77초. 장면 6·7은 화면 녹화로는 보일 수 없는 것(나가는 길, 쌓이는 데이터)을 그림으로 보인다: 코드로 만드는 까닭이다.

- 장면 2–5의 화면은 앱의 실제 컴포넌트다(`DocText`, `TermMark`의 밑줄, `NoteMarks`, `TintedWords`, `MemoForm`, `MemoList`, 대화의 `AssistantText`·`WriteApproval`·`UserMessage`): 갤러리가 서버 없이 그리는 조각들.
- 장면 7의 수는 실제 책에서 센 것이다(`scripts/edit-stats.ts`가 글 없이 수만 낸다). 영상에는 그때의 수를 적고, 센 날을 작게 밝힌다.
- 장면 6·7의 말은 지금 있는 것만 말한다: 나가는 것의 기록은 있다(`egress.jsonl`). 훈련 파이프라인은 아직 없다 — "is a lesson"은 데이터가 쌓인다는 말이고, 사이트에서 "설계 단계"라고 밝힌다.

### 움직임의 방향 (2026-12-13 결정)

스틸(`video/`, `pnpm --dir video stills`)을 보고 정했다.

| 무엇 | 결정 |
|---|---|
| 길이와 박자 | 77초가 아니라 **60초 안팎**. 고르게 가지 않는다: 앞은 빠르게(장면 0–2를 15초 안에), 장면 3에서만 느려지고(Allow를 누르기 전 반 박자 멈춤 — 영상에서 가장 남아야 할 1초), 4와 5는 같은 리듬의 변주로 짧게 잇고, 7에서 다시 느려져 수가 서며 닫는다. 길이(초): 0 2.5 · 1 5 · 2 7 · 3 13 · 4 7 · 5 7 · 6 7 · 7 9 · 8 3 |
| 카피 | 화면 위에 겹치지 않는다. 장면 앞에 따로 서되(1.2초쯤) 칸막이가 아니라 문이다: 카피가 물러나는 자리에서 그 장면의 화면이 나온다 |
| 장면 5 | 두 순간을 잇는다: 메모 폼(`5`) → 칠해진 말과 문단 아래의 메모(`5b`) |
| 장면 6 | 6a(울타리 "This Mac" 안의 책, 글 세 줄만 선을 넘는다). 기록의 줄은 처음부터 있지 않다: 글이 선을 넘을 때마다 한 줄씩 찍힌다 |
| 장면 7 | 7a로 시작해 7b가 된다: 한 문단 위에 겹쳐 있던 세 겹(초벌·고침·이유)이 옆으로 펴진다. 수는 마지막에, 크게, 하나씩 센다 |
| 모델 단추 | 장면 3의 입력창에서 뺀다(이야기는 "묻고 쓰는 조수"이지 모델 고르기가 아니다). 없는 이름표를 지어 넣지 않는다 |
| 소리 | 소리 없이 보아도 뜻이 선다: 사이트에서는 소리 없이 돈다. 음악은 덤이다 |
| 셋째 색 | 허락 카드의 지운 글(빨강)과 기다리는 점(주황)은 앱 그대로 둔다 |

## 4. 사이트 — 섹션과 카피

한 페이지, 위에서 아래로. 앱의 색(흑백 바탕, 주석의 파랑 `--note`, 메모의 노랑 `--memo`)과 글꼴(화면은 Inter, 책의 글은 Literata·Noto Serif KR).

| # | 섹션 | 카피 | 담는 것 |
|---|---|---|---|
| 1 | 첫 화면 | **A translator's desk for a whole book.** — fitz keeps the source, the translation, the notes and the reasons in one place, with an AI that asks before it writes. | 전체 영상(자동 재생, 소리 없음, 누르면 처음부터 소리와 함께) |
| 2 | 한 문단이 완성되기까지 | **One paragraph, start to finish.** | 탭 넷(Translate · Ask · Annotate · Decide), 탭마다 그 장면의 짧은 영상과 두 줄 설명 |
| 3 | 핵심 | **Built for the book, not the sentence.** | 카드 여섯: *Knows the whole book* (Claude reads the chapters, the glossary and the notes — as text) · *Asks before it writes* (every change is a card: before, after, allow or decline; undo takes it back) · *One name, one spelling* (a glossary that marks every term and tells you where the translation missed it) · *Notes that stay attached* (the author's notes anchored to the words, in the source and in the translation) · *Reasons on the record* (memos for what was ambiguous, disputed, or decided — for the editor, or for you) · *The manuscript stays home* (the PDF and its pages never go to a model; what does go is logged) |
| 4 | 이해하는 층 | **Understanding is a layer, not a feature.** | 네 층의 그림(the text and its anchors → what is said of it → how it grows → what you see and export), `docs/understanding.md` §2 그대로 |
| 5 | 데이터 | **Every edit is a lesson.** — A finished translation shows the result. fitz keeps the path: the draft, the correction, and why. | 실제 수(글 없이), 한 문단의 세 겹 그림, 그 묶음이 되는 훈련 데이터의 종류(post-edit pairs · preference pairs · accept/decline signals · decisions with reasons), 상태를 밝힌다: **Recorded today** / **Designed, not built yet**. 권리: only data the translator and the rights holder agree to; collected on the device; exported by choice |
| 6 | 앞으로 | **Next.** | Word export with notes and editor comments · A wiki of the book that Claude researches and the translator approves · A model that runs on the desk |
| 7 | 끝 | fitz — built by a translator, while translating a book. | 연락처(사용자가 정한다) |

## 5. 원칙

- **화면은 진짜다.** 영상과 사이트의 앱 화면은 앱의 컴포넌트를 그대로 쓴다. 따로 그린 흉내가 아니다. 앱이 바뀌면 함께 바뀐다.
- **있는 것만 있다고 말한다.** 만든 것, 설계한 것, 하려는 것을 섞지 않는다(§3의 장면 7, §4의 5·6).
- **쓰는 것처럼 보인다 (2026-12-12 사용자).** 구도는 움직인다: 화면 전체를 멀리서 보이는 그림이 아니라, 쓰는 사람의 눈이 가는 곳을 카메라가 따라간다 — 다가가고, 옆으로 옮기고, 한 구절에 머문다. 커서가 움직이고, 글자가 쓰이는 속도로 쓰이고, 누른 것이 눌린다. 장면마다 구도가 다르다(가까이·비스듬히·넓게).
- **움직임은 뜻이 있을 때만.** 무엇이 어디서 어디로 가는지를 보이는 움직임(글이 쓰인다, 주석이 건너간다, 글만 선을 넘는다)이고, 꾸밈은 아니다. 한 번에 하나가 움직인다. `prefers-reduced-motion`이면 사이트의 움직임은 멈춘다.
- **조수는 "the agent"라 부른다 (2026-12-13 사용자).** 영상과 사이트의 글 어디에도 모델이나 회사의 이름을 쓰지 않는다: 그림의 이름표, 수의 이름("by the agent"), 카피, 그리고 영상 속 입력창의 안내("Message the agent", `PromptInput`의 `placeholder`). "Powered by …" 같은 말도 쓰지 않는다. 앱 자체의 화면 글은 그대로다.
- **색은 둘.** 파랑은 주석, 노랑은 메모. 나머지는 흑백이다. 앱에서의 뜻 그대로다.
- **shadcn 그대로.** 사이트의 조각은 앱의 `components/ui/`를 쓴다(Card, Badge, Tabs, Button, Separator). 새로 드는 것은 shadcn CLI로 넣는다.

## 6. 사용자가 할 것

- 영상에 크게 나오는 한국어 문단을 한 번 읽고 고친다(초벌은 에이전트가 쓴다).
- 음악을 고른다(저작권 없는 음원).
- 사이트를 올릴 곳과 연락처를 정한다.
