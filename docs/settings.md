# 설정 창 — 번역가가 고르는 값을 한 곳에서 (2026-12-06 설계)

번역가가 고르는 값(테마, 새 대화의 모델, 번역 원칙)을 한 창에서 보고 바꾸는 설계다. 화면 상태(패널 폭, 있던 곳, 쓰다 만 글)는 지금처럼 저절로 남고 이 창에 나오지 않는다(`docs/view-state.md`). 만들 때 이 문서를 같은 커밋에서 고친다.

## 1. 창

shadcn 블록 `sidebar-13`(대화상자 안의 사이드바)을 쓴다. 블록이 요구하는 것 중 `sidebar`, `breadcrumb`, `button`은 이미 있고 이 앱의 모양(`base-luma`)으로 고쳐져 있으므로 덮어쓰지 않는다. 새로 드는 것은 `dialog` 하나다. 블록의 파일은 레지스트리 경로와 아이콘 자리표시를 이 앱의 것으로 바꿔 `components/settings-dialog.tsx`에 둔다.

- 여는 길: 사이드바 아래의 Settings, 그리고 ⌘, (맥 앱의 관례).
- 창이 열려 있는 동안 뒤의 단축키(⌘L, ⌘[, ⌘], ⌘Z, ⌘B, ⌃⌘1…)는 듣지 않는다. 모달 뒤의 화면이 바뀌면 안 된다.
- 화면 글은 영어다(화면 언어는 영어로 유지, 2026-12-05 결정).

| 섹션 | 내용 |
|---|---|
| Appearance | 테마: System · Light · Dark |
| Agents | 새 대화의 모델, 계정(로그인 상태, Sign in). 아이콘은 AI 표시(`AiMagicIcon`) |
| Translation | 번역 원칙 |
| Shortcuts | 단축키 목록(보기만) |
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
- 화면에서 고름: 화면 → `setTheme` 요청 → 서버 → `ToShell { theme }` → 셸이 `nativeTheme`을 바꾸고 `window.json`에 두고 메뉴의 라디오를 고친다 → `ToServer { theme }` → 서버가 모든 화면에 알린다.
- 메뉴에서 고름: 셸 → `ToServer { theme }` → 서버가 모든 화면에 알린다.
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

시스템 프롬프트(`server/agent/session.ts`)의 다섯 줄 원칙만 고칠 수 있다. 그 앞의 지시문("in their words. Follow them …")과 나머지 작업 규칙은 앱의 것이라 고정이다.

- 키가 없으면 지금의 다섯 줄이 쓰인다. 설정 창에 "기본값으로 되돌리기"가 있다.
- 비우면 원칙 부분 전체를 보내지 않는다.
- 길이 상한을 둔다(매 요청마다 Claude에게 간다).
- ⌘Z로 되돌리지 않는다(`ops`에 남기지 않는다). 다른 설정과 같다. `meta.last_edit_at`도 건드리지 않는다: 책의 글이 바뀐 것이 아니다.
- 적용 시점: 시스템 프롬프트는 Claude Code를 띄울 때의 옵션이다. 저장하면 일하는 중이 아닌 대화의 Claude Code를 닫아, 다음 메시지부터 새 원칙으로 뜨게 한다. 이어 가는 대화(resume)에 새 프롬프트가 쓰이는지는 4번 덩어리 시작에서 잰다.

## 3. 순서

한 덩어리씩 만들고, 덩어리마다 관련 테스트만 돌리고 보고한 뒤 다음으로 간다. 전체 검사(`.octave/config.toml`의 check, `pnpm test:app` 포함)는 마지막에 한 번.

| # | 덩어리 | 확인 | 상태 |
|---|---|---|---|
| 1 | 창 뼈대: `dialog` 추가, `settings-dialog.tsx`, 섹션 다섯, 사이드바의 Settings와 ⌘,, 열린 동안 뒤의 단축키 막기 | e2e 하나: 사이드바·⌘,로 열고, 섹션을 바꾸고, Esc로 닫힘. 열린 동안 ⌘L이 Claude 패널을 열지 않음 | **끝남(2026-12-06)**: `e2e/settings.spec.ts` 2개. 창이 열린 동안 Escape·Tab 말고는 어떤 키도 뒤의 화면에 가지 않는다(뒤의 단축키는 모두 window에서 듣는다). 길은 둘이다: 창 안에서 누른 키는 창의 컨트롤이 들은 뒤 창을 나가며 멈추고(`onKeyDown`), 창 밖에서 온 키(열리자마자 눌러 포커스가 아직 창에 들어오기 전)는 window의 capture 단계에서 멈춘다. 둘째가 없으면 ⌘, 바로 뒤의 ⌘L이 Claude 패널을 열었다(15번 반복에 2번). 섹션 상태는 창이 열릴 때 만들어지고 닫히면 사라져, 늘 첫 섹션에서 열린다. 블록의 `hidden md:flex`는 뺐다: 창 최소 폭 720이 768보다 좁아 섹션 목록이 사라진다. 폭은 `min(700px, 100%-2rem)` |
| 2 | 테마: §2.1의 통로, Appearance 섹션 | 단위: 셸 채널 메시지 검사, 서버의 중계. e2e: 셸 없는 서버에서는 고를 수 없음. 진짜 앱 확인은 마지막 `test:app`에 | **끝남(2026-12-06)**, 진짜 앱 테스트만 6번에서 돈다. 규약 31. `server/appearance.ts`가 셸이 말한 테마를 쥐고, 화면의 요청을 셸에 묻는다(화면의 말만으로는 바꾸지 않는다). 셸–서버 채널: `ServerConfig.theme`(없으면 셸이 없는 것), 서버 → 셸 `{ theme }`(첫 메시지 `ready` 뒤에 몇 번이든), 셸 → 서버 `ShellSays { theme }`(시작 뒤에 몇 번이든, 책을 여는 중에도). 셸은 테마를 바꾸고 `window.json`에 두고 메뉴를 다시 만들고 서버에 알린다. 충돌 뒤 다시 띄운 서버에는 그때의 테마를 준다. 화면은 고른 것을 바로 보이고, 서버가 알린 것이 최종이다(늦게 온 `getTheme` 답은 버린다). 테스트: `server/main.test.ts` 3개(프로세스 사이의 중계, 여는 중에 온 테마, 셸 없음), `e2e/settings.spec.ts` 2개와 `e2e/settings-no-shell.spec.ts` 1개(e2e 하네스가 셸 노릇: 시작 테마를 주고, 묻는 테마를 그대로 되돌려 말한다), `e2e/app.spec.ts` 1개(설정에서 Dark → 창·`window.json`·메뉴, 메뉴에서 Light → 열린 설정, 서버 충돌 뒤에도 Light) |
| 3 | 새 대화의 모델: `settings.json` 두 키, `host`의 규칙, Agents 섹션 | 단위(`host.test.ts`): last / fixed / 제공되지 않는 모델 / 거절 대체는 기억하지 않음. e2e 하나 | **끝남(2026-12-06)**. 규약 32. `Choice`·`Effort`는 `shared/protocol.ts`로 옮겼다(`Settings`가 쓰므로. `live-protocol.ts`는 다시 내보낸다). 서버의 설정 저장소 하나를 화면 요청과 `host`가 함께 쓴다. 화면: shadcn `radio-group`(새 파일), 모델·effort는 `Select`. effort 목록은 늘 다섯을 보이고 모델이 못 쓰는 것은 막는다: 목록이 줄어 고른 값이 빠지면 Base UI가 처음 값으로 되돌린다(재현: Opus·Max → Haiku를 고르면 High가 아니라 Medium이 저장됐다). 테스트: `models.test.ts` 6개, `host.test.ts` 1개 + 거절 대체 확인, `live.test.ts` 대화 없는 `models`, `e2e/settings-agents.spec.ts` 3개 |
| 4 | 번역 원칙: resume 측정, `meta` 키와 요청 둘, 프롬프트 조립, 저장 후 쉬는 Claude Code 닫기, Translation 섹션 | 단위: 프롬프트 조립(기본·고침·비움), 저장·읽기. `docs/data-contract.md` 고침. e2e 하나 | |
| 5 | 보기만 하는 섹션: 계정, 단축키, About | e2e 하나 | |
| 6 | 전체 검사, 문서 정리 | `.octave/config.toml`의 check 모두 | |
