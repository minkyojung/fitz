# 설정 창 — 번역가가 고르는 값을 한 곳에서 (2026-12-06 설계)

번역가가 고르는 값(테마, 새 대화의 모델, 번역 원칙)을 한 창에서 보고 바꾸는 설계다. 화면 상태(패널 폭, 있던 곳, 쓰다 만 글)는 지금처럼 저절로 남고 이 창에 나오지 않는다(`docs/view-state.md`). 만들 때 이 문서를 같은 커밋에서 고친다.

## 1. 창

shadcn 블록 `sidebar-13`(대화상자 안의 사이드바)을 쓴다. 블록이 요구하는 것 중 `sidebar`, `breadcrumb`, `button`은 이미 있고 이 앱의 모양(`base-luma`)으로 고쳐져 있으므로 덮어쓰지 않는다. 새로 드는 것은 `dialog` 하나다. 블록의 파일은 레지스트리 경로와 아이콘 자리표시를 이 앱의 것으로 바꿔 `components/settings-dialog.tsx`에 둔다.

- 여는 길: 사이드바 아래의 Settings, 그리고 ⌘, (맥 앱의 관례).
- 창이 열려 있는 동안 뒤의 단축키(⌘L, ⌘[, ⌘], ⌘Z, ⌘B, ⌃⌘1…)는 듣지 않는다. 모달 뒤의 화면이 바뀌면 안 된다.
- 화면 글은 영어다(화면 언어는 영어로 유지, 2026-12-05 결정).

배치(2026-12-06, 사용자가 보인 Linear의 설정 화면처럼): 오른쪽 내용은 앱 본문과 같은 바탕(`bg-background`)이라 왼쪽 목록과 색으로 나뉜다(어두운 테마에서는 대화상자 바탕과 사이드바 색이 같아 경계가 없었다). 섹션마다 설정을 둥근 카드(`Group`, `bg-muted/50`)에 한 줄씩(`Row`): 왼쪽에 제목과 짧은 설명 한 줄, 오른쪽에 컨트롤, 줄 사이에 가는 선. 컨트롤은 선택 상자(`Select`)로 통일했다(테마의 토글 셋, 새 대화의 라디오 둘을 바꿈). 줄은 shadcn `Item`을 쓰지 않았다: `Item`의 자기 테두리가 카드의 구분선을 가린다.

- 목록은 선택 상자 아래로, 오른쪽 끝을 맞춰 연다(`alignItemWithTrigger={false}`, `align="end"`). shadcn `SelectContent`의 기본(`alignItemWithTrigger` 참, Base UI가 맥의 팝업 메뉴를 따른 것)은 고른 항목이 선택 상자 자리에 오도록 목록을 그 위에 겹쳐 놓아, 선택 상자와 카드를 덮었다. `ui/`는 고치지 않고 설정의 네 곳에만 준다. 테스트: 목록의 위쪽이 선택 상자 아래쪽보다 아래, 오른쪽 끝이 같음(고치기 전에는 199 < 235로 실패).
- 목록의 항목은 `SelectGroup`으로 감싼다(shadcn 예제의 구조). 이 앱의 shadcn `Select`에서 항목과 목록 가장자리 사이의 여백(`p-1.5`, 6픽셀)은 `SelectGroup`에만 있다: `SelectContent`와 그 안의 목록은 여백이 0이다. 감싸지 않으면 항목이 가장자리에 붙고(재 보니 위·왼쪽·오른쪽·아래 모두 0), 고른 항목의 바탕(둥글기 18)이 목록의 모서리(22)에 어긋나게 붙었다. 같은 문제가 설정의 넷, 용어집의 Kind(`term-form.tsx`), 리뷰의 단락 종류(`review-row.tsx`)에 있었고 모두 고쳤다. 테스트: `e2e/select-list.ts`의 `expectItemsInset`(네 면이 6픽셀)을 설정·`glossary.spec.ts`·`review.spec.ts`에서. 고치기 전에는 셋 다 0으로 실패.
- 머리 줄(어느 섹션인지, 닫기)은 첫 섹션 단추와 한 줄이다: 사이드바 그룹의 위아래 여백(`p-2`)과 단추 높이(`h-9`)를 그대로 쓰고, 닫기 단추를 대화상자 모서리에 따로 띄우지 않고(`showCloseButton={false}`) 그 줄 안에 둔다. 처음에는 블록의 `h-16` 머리(중심 32)와 따로 뜬 닫기(중심 32)가 첫 단추(중심 26)와 6픽셀 어긋났다. 닫기 단추는 첫 단추의 거울상이다: 줄과 같은 높이(`size-9`)에, 대화상자 오른쪽에서 첫 단추가 왼쪽에서 떨어진 만큼(`pr-2`). 그래서 둘 다 자기 모서리의 두 가장자리에서 8픽셀이다(처음에는 32픽셀 단추가 위 10, 오른쪽 16으로 어긋났다). 그 대가로 닫기의 오른쪽 끝은 카드의 오른쪽 끝(16픽셀)과 맞지 않는다. 테스트: 1280·720 창에서 셋의 세로 중심이 0.5픽셀 안, 닫기와 첫 단추의 모서리 간격이 같음.

| 섹션 | 내용 |
|---|---|
| Appearance | Theme: System · Light · Dark |
| Agents | Claude account(로그인 상태, Sign in) / New conversations(Model chosen last · Always the same, 고르면 Model 줄). 아이콘은 AI 표시(`AiMagicIcon`) |
| Translation | 번역 원칙 |
| Shortcuts | 단축키 목록(보기만). 목록은 `app/src/lib/shortcuts.ts` 한 곳 |
| About | 앱·Claude Code 버전, 책·백업·로그 폴더(보기만, Finder에서 보기) |

## 2. 값과 자리

| 값 | 자리 | 이유 |
|---|---|---|
| 테마 | 셸의 `window.json`(지금 그대로) | 셸이 창을 만들기 전에 정해야 창 배경과 첫 화면이 맞는 색이다(`docs/view-state.md` §3.2) |
| 새 대화의 모델 | 서버의 `settings.json` | 앱을 쓰는 방식이지 책이 아니다. 읽을 수 없으면 기본값으로 돌아갈 뿐이다 |
| 번역 원칙 | 책 DB의 `meta`(키 `translator_principles`) | 번역가가 쓴 글이다. 매일 백업되고 복원 때 함께 돌아온다. 용어집처럼 책과 함께 다닌다 |

### 2.1 테마: 화면 → 서버 → 셸

화면에는 preload가 없다(`electron/main.ts`). 그래서 새 통로를 열지 않고, 이미 있는 셸–서버 IPC(`shared/shellChannel.ts`)로 전한다. 진실은 셸 하나다.

- 시작: 셸이 `ServerConfig`에 지금 테마를 함께 보낸다.
- 화면에서 고름: 화면 → `setTheme` 요청 → 서버 → `ToShell { theme }` → 셸이 `nativeTheme`을 바꾸고 `window.json`에 두고 메뉴를 다시 만든다 → `ShellSays { theme }` → 서버가 모든 화면에 알린다(live `theme`).
- 메뉴에서 고름: 셸 → `ShellSays { theme }` → 서버가 모든 화면에 알린다.
- 같은 통로로 About의 "Show in Finder"도 간다: 화면 → `reveal { what }` → 서버 → `ToShell { reveal }` → 셸. 이름(`book`·`backups`·`logs`)만 오가고, 경로는 셸이 아는 것만 연다.
- 셸 없이 서버만 띄운 경우(`pnpm run server`): 테마는 고를 수 없다고 말하고, 맥의 설정을 따른다.

`docs/view-state.md` §4의 "테마를 화면 안의 버튼으로 고르기: 하지 않는다"는 이 설계로 바뀐다(2026-12-06 사용자 결정). preload 없이 된다.

### 2.2 새 대화의 모델

새 대화를 열면 직전에 쓰던 모델·effort가 골라져 있다. 설정에서 "새 대화는 항상 이 모델로 시작"을 켜면 매번 그 값으로 시작한다.

```ts
lastChoice: Choice | null              // 번역가가 마지막에 고른 값. 서버가 고를 때마다 둔다
newConversationChoice: Choice | null   // 설정에서 "Always the same"으로 정한 값. null = 마지막에 고른 값
```

처음 설계의 `{ mode, fixed }` 대신 키 둘로 줄였다: "마지막 값"으로 돌아가면 정해 둔 값은 버린다. 다시 "Always"를 고르면 그때 보이는 값(마지막 값)으로 시작한다.

- 이미 있는 대화의 모델은 지금처럼 대화마다 남는다(`agent_conversation.model`).
- `lastChoice`는 번역가가 고를 때만 바뀐다. 모델이 거절해 Claude Code가 다른 모델로 바꾼 것(`model_refusal_fallback`)은 고른 것이 아니다.
- 새 대화를 만드는 곳은 서버(`host.start` → `records.create`)다. 거기서 위 규칙으로 값을 정한다(`startingChoice`, `server/agent/models.ts`). 고른 모델이 지금 제공되지 않으면(목록이 알려진 경우) 기본값(`DEFAULT_CHOICE`, `shared/protocol.ts`)으로 시작하고, 설정 창에 그렇다고 보인다. effort는 `fitEffort`로 맞춘다. 화면도 같은 규칙으로 보이도록 `fitEffort`는 `shared/effort.ts`로 옮겼다.
- 설정 창은 모델 목록을 대화 없이 묻는다(live `models`에 `convId` 없이). 서버는 마지막으로 들은 목록을, 없으면 그것만을 위해 띄운 Claude Code에게 물어 답한다(비용 없음).

### 2.3 번역 원칙

시스템 프롬프트(`server/agent/session.ts`)의 다섯 줄 원칙만 고칠 수 있다. 그 앞의 지시문("The translator's principles, in their words. Follow them …")과 나머지 작업 규칙(`RULES`)은 앱의 것이라 고정이다. 지시문 머리는 "principles for joining sentences"에서 "principles"로 넓혔다: 번역가가 쓰는 원칙이 문장 잇기만은 아닐 수 있다.

- 키가 없으면 지금의 다섯 줄(`TRANSLATOR_PRINCIPLES`)이 쓰인다. 기본값과 같은 글을 저장하면 키를 지운다: 앱의 기본값이 나중에 바뀌면 그것을 따른다.
- 비우면(공백만 있어도) 원칙 부분 전체를 보내지 않는다. 빈 글도 저장된 값이다: 번역가가 원칙을 원하지 않는 것.
- 길이 상한 4,000자(`PRINCIPLES_MAX`, 매 요청마다 Claude에게 간다). 서버가 넘는 것을 거절하고(400), 글 상자도 그 이상 받지 않는다.
- **새 대화에만 닿는다(2026-12-06 사용자 결정)**: 아래 측정 때문이다. 이미 있는 대화를 위해 Claude Code를 다시 띄우거나 메모를 덧붙이지 않는다. 설정 창에 그렇게 적는다.
- 쓰다 만 글은 다른 칸처럼 `settings.json`의 `principlesDraft`에 둔다(`lib/drafts.ts`의 같은 장치: 0.3초 멈추면, 저장·버리기는 바로, 페이지가 갈 때 남은 것). 저장은 Save나 ⌘↩, 자동 저장은 하지 않는다: 저장된 것이 곧 다음 새 대화의 시스템 프롬프트다.
- 글은 어절 단위로 줄을 바꾼다(`break-keep`, 책의 글과 같다).
- ⌘Z로 되돌리지 않는다(`ops`에 남기지 않는다). 다른 설정과 같다. `meta.last_edit_at`도 건드리지 않는다: 책의 글이 바뀐 것이 아니다.
- 적용 시점: **측정함(2026-12-06, Claude Code 2.1.332, `.context/measure-resume-prompt*.ts`)**: 이어 가는 대화(resume)는 그 대화를 시작할 때의 시스템 프롬프트를 그대로 쓴다. resume에 넘긴 `systemPrompt`는 쓰이지 않는다. Haiku·low로 프롬프트 A("APPLE"로만 답하라)로 한 턴, 프롬프트 B("BANANA")로 resume해 한 턴, 프롬프트 C(암호 ZEBRA-7을 그대로 인용하라)로 resume해 "시스템 프롬프트를 인용하라"고 한 턴: 답은 셋 다 APPLE, 대화 파일의 요청 셋이 모두 A의 `shapeHash`(시스템 프롬프트와 도구로 만든 값)를 가리켰다. 그래서 Claude Code를 닫고 다시 띄워도 이미 있는 대화에는 새 원칙이 가지 않는다. 고친 원칙이 닿는 곳은 새 대화뿐이다.

## 3. 순서

한 덩어리씩 만들고, 덩어리마다 관련 테스트만 돌리고 보고한 뒤 다음으로 간다. 전체 검사(`.octave/config.toml`의 check, `pnpm test:app` 포함)는 마지막에 한 번.

| # | 덩어리 | 확인 | 상태 |
|---|---|---|---|
| 1 | 창 뼈대: `dialog` 추가, `settings-dialog.tsx`, 섹션 다섯, 사이드바의 Settings와 ⌘,, 열린 동안 뒤의 단축키 막기 | e2e 하나: 사이드바·⌘,로 열고, 섹션을 바꾸고, Esc로 닫힘. 열린 동안 ⌘L이 Claude 패널을 열지 않음 | **끝남(2026-12-06)**: `e2e/settings.spec.ts` 2개. 창이 열린 동안 Escape·Tab 말고는 어떤 키도 뒤의 화면에 가지 않는다(뒤의 단축키는 모두 window에서 듣는다). 길은 둘이다: 창 안에서 누른 키는 창의 컨트롤이 들은 뒤 창을 나가며 멈추고(`onKeyDown`), 창 밖에서 온 키(열리자마자 눌러 포커스가 아직 창에 들어오기 전)는 window의 capture 단계에서 멈춘다. 둘째가 없으면 ⌘, 바로 뒤의 ⌘L이 Claude 패널을 열었다(15번 반복에 2번). 섹션 상태는 창이 열릴 때 만들어지고 닫히면 사라져, 늘 첫 섹션에서 열린다. 블록의 `hidden md:flex`는 뺐다: 창 최소 폭 720이 768보다 좁아 섹션 목록이 사라진다. 폭은 `min(700px, 100%-2rem)` |
| 2 | 테마: §2.1의 통로, Appearance 섹션 | 단위: 셸 채널 메시지 검사, 서버의 중계. e2e: 셸 없는 서버에서는 고를 수 없음. 진짜 앱 확인은 마지막 `test:app`에 | **끝남(2026-12-06)**, 진짜 앱 테스트만 6번에서 돈다. 규약 31. `server/appearance.ts`가 셸이 말한 테마를 쥐고, 화면의 요청을 셸에 묻는다(화면의 말만으로는 바꾸지 않는다). 셸–서버 채널: `ServerConfig.theme`(없으면 셸이 없는 것), 서버 → 셸 `{ theme }`(첫 메시지 `ready` 뒤에 몇 번이든), 셸 → 서버 `ShellSays { theme }`(시작 뒤에 몇 번이든, 책을 여는 중에도). 셸은 테마를 바꾸고 `window.json`에 두고 메뉴를 다시 만들고 서버에 알린다. 충돌 뒤 다시 띄운 서버에는 그때의 테마를 준다. 화면은 고른 것을 바로 보이고, 서버가 알린 것이 최종이다(늦게 온 `getTheme` 답은 버린다). 테스트: `server/main.test.ts` 3개(프로세스 사이의 중계, 여는 중에 온 테마, 셸 없음), `e2e/settings.spec.ts` 2개와 `e2e/settings-no-shell.spec.ts` 1개(e2e 하네스가 셸 노릇: 시작 테마를 주고, 묻는 테마를 그대로 되돌려 말한다), `e2e/app.spec.ts` 1개(설정에서 Dark → 창·`window.json`·메뉴, 메뉴에서 Light → 열린 설정, 서버 충돌 뒤에도 Light) |
| 3 | 새 대화의 모델: `settings.json` 두 키, `host`의 규칙, Agents 섹션 | 단위(`host.test.ts`): last / fixed / 제공되지 않는 모델 / 거절 대체는 기억하지 않음. e2e 하나 | **끝남(2026-12-06)**. 규약 32. `Choice`·`Effort`는 `shared/protocol.ts`로 옮겼다(`Settings`가 쓰므로. `live-protocol.ts`는 다시 내보낸다). 서버의 설정 저장소 하나를 화면 요청과 `host`가 함께 쓴다. 화면: shadcn `radio-group`(새 파일), 모델·effort는 `Select`. effort 목록은 늘 다섯을 보이고 모델이 못 쓰는 것은 막는다: 목록이 줄어 고른 값이 빠지면 Base UI가 처음 값으로 되돌린다(재현: Opus·Max → Haiku를 고르면 High가 아니라 Medium이 저장됐다). 테스트: `models.test.ts` 6개, `host.test.ts` 1개 + 거절 대체 확인, `live.test.ts` 대화 없는 `models`, `e2e/settings-agents.spec.ts` 3개 |
| 4 | 번역 원칙: resume 측정, `meta` 키와 요청 둘, 프롬프트 조립, 저장 후 쉬는 Claude Code 닫기, Translation 섹션 | 단위: 프롬프트 조립(기본·고침·비움), 저장·읽기. `docs/data-contract.md` 고침. e2e 하나 | **끝남(2026-12-06)**. 측정 결과로 "저장 후 쉬는 Claude Code 닫기"는 하지 않는다(새 대화에만 닿는다, §2.3). 규약 33. `meta.translator_principles`(`writer.setPrinciples`, `book.principles()`), 요청 `getPrinciples`·`setPrinciples`, `systemPrompt(principles)`, `host`가 Claude Code를 띄울 때 책의 원칙을 준다. 테스트: `session.test.ts`(기본·고침·비움), `commands.test.ts`(기록 밖, 마지막 편집 그대로, null이면 지움), `http.test.ts`(기본값, 저장, 4,001자 거절, 되돌리기), `host.test.ts`(띄울 때의 원칙), `drafts.test.ts`(쓰다 만 원칙), `e2e/settings-principles.spec.ts` 2개 |
| 5 | 보기만 하는 섹션: 계정, 단축키, About | e2e 하나 | ① 계정 **끝남(2026-12-06)**: Agents 섹션 맨 위. `useClaudeAuth`를 그대로 쓰고 `asked`(서버가 답했는지)만 더했다: 묻는 중과 물을 수 없음이 둘 다 null이었다. 로그인 방식만 보이고 이메일·조직은 읽지 않는다. 로그아웃이면 Sign in(터미널), 창에 포커스가 돌아오면 다시 묻는다. 테스트: `e2e/claude-sign-in.spec.ts`의 첫 테스트에 더함(로그아웃 → 설정의 Sign in → 패널에서 로그인 → 설정이 로그인을 말함), `settings-agents.spec.ts`에 로그인 표시. 처음에는 파일을 따로 두었는데 전체 실행에서 실패했다: 같은 조건(로그아웃으로 시작)의 테스트 파일은 테스트 서버를 순서 없이 나눠 쓰고, 기존 파일이 먼저 로그인해 버렸다. 로그인 흐름을 순서대로 다루는 파일 안으로 옮겼다. ② 단축키 **끝남**: 목록은 `app/src/lib/shortcuts.ts` 한 곳, 항목마다 그 키를 듣는 파일을 적었다(키를 바꾸면 거기서 함께 고친다. 목록과 실제 키가 같은지를 기계로 맞춰 보지는 않는다: 키마다의 동작은 이미 각자의 테스트가 있다). 같이 누르는 키는 붙여, 다른 길은 `/`로 나눠 보인다(처음에는 둘이 같아 보여 "⌘[ ⌘]"가 네 키 조합처럼 읽혔다). 테스트: `settings.spec.ts` 1개. ③ About **끝남**: 규약 34. `server/about.ts`: fitz 버전(`package.json`), Claude Code 버전(SDK `package.json`의 `claudeCodeVersion`. SDK의 exports가 그 파일을 막아 진입 파일 옆에서 읽는다), 책·백업·로그(셸이 `ServerConfig.logFile`로 준다). "Show in Finder"는 화면 → 서버 → 셸, 이름(`book`·`backups`·`logs`)으로만: 셸은 자기가 아는 경로만 연다(책·로그는 `showItemInFolder`, 백업 폴더는 `openPath`). 셸이 없으면(테마를 받지 못한 서버) 단추가 없다. 테스트: `main.test.ts` 2개(중계, 경로 거절, 셸 없음), `settings.spec.ts` 1개(하네스가 셸 노릇을 하며 받은 부탁을 남긴다), `settings-no-shell.spec.ts` 1개, `app.spec.ts` 1개(6번에서) |
| 6 | 전체 검사, 문서 정리 | `.octave/config.toml`의 check 모두 | **끝남(2026-12-06)**, `60f7404`을 커밋된 그대로(다른 세션의 커밋 안 된 변경 없이) 따로 꺼내 돌렸다: types·lint·build 통과, server 504/504, server-electron 422/422, browser `test:e2e` 149/149, `test:app` 13/14. 실패한 하나("the page's header is the window's", 끌기 영역 높이 52 대신 56)는 설정 작업 전 커밋 `6f39274`에서도 같은 값으로 실패한다: 이 작업과 무관(창 머리 배치). 처음 돌린 전체 browser에서 설정 계정 테스트가 실패했다: 같은 조건의 테스트 파일이 서버를 나눠 쓰며 먼저 로그인해 버렸다(5번 ① 참고). 고친 뒤 전부 통과 |
