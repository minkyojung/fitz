# 화면 상태의 보관 — 새로고침과 재실행 뒤에도 있던 곳에서 (2026-12-04 설계, 아직 만들지 않음)

번역가가 어디에서 어떤 배치로 일하고 있었는지를, 새로고침(⌘R)·서버 재시작·앱 재실행 뒤에도 그대로 여는 설계다. 메인 화면만 다룬다. 만들 때 이 문서와 `docs/stack.md`의 "화면 배치의 보관"을 같은 커밋에서 고친다.

## 1. 지금 (2026-12-04 확인)

| 상태 | 있는 곳 | ⌘R·서버 재시작 | 재실행 |
|---|---|---|---|
| Claude 패널 폭 | 서버 `settings.json` | 남음 | 남음 |
| Claude 패널 열림 | `sessionStorage` (`App.tsx`) | 남음 | 사라짐 |
| 대화 id | `sessionStorage` (`use-claude.ts`) | 남음 | 사라짐 |
| 테마 | `localStorage` (`theme-provider.tsx`) | 남음 | 사라짐 |
| 사이드바 열림 | 쿠키에 쓰기만 하고 읽지 않음 (`ui/sidebar.tsx`) | 사라짐 | 사라짐 |
| 단계(Review/Translate), 장, 용어집 열림 | `useState` (`App.tsx`) | 사라짐 | 사라짐 |
| 번역 화면의 스크롤 위치 | DOM | 사라짐 | 사라짐 |
| 리뷰에서 고른 단락과 쪽 | `useState` (`review-view.tsx`) | 사라짐 | 사라짐 |
| 리뷰의 스캔 패널 폭 | 고정 45% (`review-view.tsx`) | 사라짐 | 사라짐 |

책의 데이터는 잃지 않는다. 치던 글은 서버의 임시본으로 남는다(`saveDraft`).

## 2. 원인

- 셸은 "화면은 서버가 가진 것 말고는 갖지 않으니 재시작은 새로고침이다"를 전제로 한다(`electron/main.ts`의 `open`). 그런데 화면 상태 대부분은 화면의 메모리에만 있다.
- 브라우저 저장소는 실행마다 사라진다. 포트가 실행마다 바뀌어 주소(origin)가 달라지기 때문이다. 그래서 `docs/stack.md`가 배치는 서버의 설정 파일에 둔다고 정했지만, Claude 패널 폭에만 적용되어 있다.
- shadcn 사이드바의 쿠키는 Next.js 서버가 읽는다는 전제의 코드다. 이 앱에서는 아무도 읽지 않는다.

## 3. 설계

**있던 길을 넓힌다.** 모든 화면 상태를 이미 있는 `Settings`(`shared/protocol.ts`)에 두고, `getSettings`·`saveSettings`로만 읽고 쓴다. 새 저장소, 새 요청은 없다. 책 DB에는 넣지 않고 ⌘Z로도 되돌리지 않는다.

```ts
View = { stage: "review" | "translate", chapterId: int, glossary: boolean, segmentId: int | null }
Settings = {
  claudeWidth, claudeOpen, sidebarOpen, view: View | null,
  scanSize: number | null,                              // 리뷰에서 스캔이 차지하는 폭(%), 접으면 0
  conversationId: string | null,                       // 마지막에 연 대화
  claudeDraft: { convId: string, text: string } | null, // 입력창에 쓰다 만 글
  theme: "system" | "light" | "dark" | null,
}   // null은 아직 정한 적 없음
```

- **`view`는 한 덩어리로 저장한다.** 이름을 `place`로 하지 않은 것은 Claude에게 보내는 `Place`(`shared/live-protocol.ts`)와 헷갈리지 않게 하려는 것이다. 단락은 장에 속한다. 따로 쓰면 반만 바뀐 상태가 생긴다. `save`는 최상위 키 단위로 합치므로, 덩어리째 바뀐다.
- **스크롤 위치는 픽셀이 아니라 단락 id로 둔다.** 번역 화면에서는 보이는 맨 위 단락, 리뷰에서는 고른 단락이다. 창 폭이나 글꼴이 바뀌어도 같은 자리가 열린다. 리뷰의 쪽은 고른 단락의 `pageStart`에서 이미 계산된다.
- 이것은 `docs/assistant.md` §13 순서 4의 "번역가가 있는 곳"과 같은 값이다. 보이는 단락을 재는 코드는 한 번만 만들어 둘 다 쓴다.

**읽기: 불러온 뒤에 상태를 만든다.** `App`은 불러오기와 오류만 맡는다. 화면은 `<Workspace initial={settings} …>`로 나누고, 그 안의 `useState` 초기값이 저장된 값을 바로 쓴다. 덮어쓰는 effect가 없고, 엉뚱한 장이 잠깐 보이지도 않는다. 사이드바는 `SidebarProvider`의 `open`·`onOpenChange`로 제어한다. `ui/`는 고치지 않는다.

**쓰기: 함수 하나.** `keep(patch)`가 `saveSettings`를 부르고, 실패하면 토스트를 띄운다. 지금 `App.tsx`에서 패널 폭을 저장하는 코드를 이리로 옮긴다.
- 요청은 순서대로 보낸다(`use-segment-edits.ts`의 `draftQueue`처럼 promise를 잇는다). 늦게 도착한 옛 값이 새 값을 덮지 않게 한다.
- 스크롤은 0.5초 debounce한다. `pagehide`에서는 남은 것을 `keepalive` fetch로 보낸다.

**없어진 장·단락.** 판본을 옮기거나 백업을 복원하면 저장된 id가 없을 수 있다.
- 장: 이미 첫 장으로 간다(`chapters.find(…) ?? chapters[0]`).
- 단락: `chapter-view`의 `goTo`가 없는 단락에는 아무것도 하지 않아, 장의 맨 위가 열린다. 복원은 `block: "start"`로 스크롤해야 하므로 `goTo`에 그 선택을 더한다.

**서버.** `server/settings.ts`는 지금 키 하나만 틀려도 파일 전체를 버린다. 키마다 따로 검사해 틀린 키만 기본값으로 돌린다. `Settings`가 strict 스키마이므로 `PROTOCOL_VERSION`을 올린다.

**가운데의 대화(2026-12-06).** 창의 가운데는 장·용어집·대화 중 하나다(`App`의 `middle`). 지금 `View.glossary`는 불리언이라 대화를 담지 못한다. 2단계에서 `glossary`를 `middle: "chapter" | "glossary" | "chat"`으로 바꾸고 규약 버전을 올린다.

**대화.** `use-claude.ts`의 `windowConversation`·`chooseConversation`이 `sessionStorage` 대신 `conversationId`를 읽고 쓴다. 재실행하면 마지막 대화가 열린다. 창이 둘이면 같은 대화를 연다. 이 앱의 창은 하나다.

**쓰다 만 글.** `claude-panel.tsx`의 `Thread`가 `claudeDraft`를 초기값으로 받는다. `convId`가 지금 대화와 같을 때만 쓴다.
- 치는 동안은 스크롤과 같은 debounce로 저장한다.
- 보낼 때는 기다리지 않고 바로 `null`로 저장한다. 남은 debounce도 버린다. 그러지 않으면 보낸 글이 새로고침 뒤 입력창에 다시 나타난다.
- 대화를 바꾸면 그 대화의 글은 버린다. 지금도 `Thread`가 대화마다 새로 그려지며 버린다.

**테마.** 기본은 `system`(맥의 설정을 따름)이다. `light`나 `dark`를 고르면 서버에 남는다. `theme-provider.tsx`는 `localStorage` 대신 이 값을 받아 쓰고, 바꿀 때 `keep`을 부른다. 설정은 책을 열 때 함께 오므로, 그 전의 "Opening the book…" 화면은 시스템 테마로 그려진다. 맥과 다른 테마를 골랐다면 그 짧은 순간에 색이 한 번 바뀐다.

**지울 것.** `sessionStorage`(`App.tsx`의 `CLAUDE_OPEN`, `use-claude.ts`의 `fitz:conversation`, `fitz:conversation-known`)와 `localStorage`(`theme-provider.tsx`). 이로써 화면은 브라우저 저장소를 쓰지 않는다.

## 4. 고르지 않은 길

- URL(해시)에 위치 담기: ⌘R만 해결한다. 셸이 실행과 서버 재시작 때마다 `/?token=…`을 새로 열기 때문이다. 진실이 두 곳이 되기도 한다.
- 포트를 고정하거나 `app://` 프로토콜로 주소를 고정해 `localStorage` 쓰기: 실행마다 새 포트와 토큰을 쓰는 보안 모델(`docs/stack.md` §3의 1·2)을 건드린다.

## 5. 사용자 결정 (2026-12-04)

| 질문 | 결정 |
|---|---|
| 재실행 뒤 마지막 대화를 다시 열까 | 연다 |
| 테마 | 기본은 시스템을 따르고, 고르면 서버에 남긴다 |
| Claude 입력창에 쓰다 만 글 | 남긴다 |

## 6. 순서

| # | 덩어리 | 끝났다는 확인 |
|---|---|---|
| 1 | 서버: `Settings` 확장, 키마다 검사, 규약 버전 | `server/settings.test.ts`: 새 필드를 저장하고 읽음, 틀린 키 하나만 기본값. **끝남(2026-12-04)**: 규약 18 |
| 2 | 화면: `Workspace` 분리, `keep`(순서 보장·debounce·`pagehide`), 사이드바·패널·단계·장·용어집 | e2e 하나: 3장 → Review → 사이드바 닫기 → ⌘R → 그대로 |
| 3 | 화면: 스크롤 위치·리뷰의 고른 단락·스캔 폭 | 같은 e2e에 단락 N까지 스크롤을 더함 |
| 4 | 화면: 대화 id, 쓰다 만 글, 테마 | 같은 e2e에 더함: 글을 치다 ⌘R → 남음. 보낸 뒤 ⌘R → 비어 있음 |

재실행 경로는 `pnpm test:app`(창이 뜸)으로 PR 전에만 확인한다.
