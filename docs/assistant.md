# 조수 (Claude) — 번역 조수의 설계

fitz의 조수는 Claude Code이고, 서버가 Claude Agent SDK로 띄운다. 이 문서는 원칙, 구조, SDK 설정, 만드는 순서를 적는다. 규칙의 출처는 프로토타입(브랜치 `minkyojung/build-ocr-translation-editor`의 `docs/agent.md`와 `server/agent/`, 2026-11-29에 읽음)과 Octave에서 실측한 하네스 규칙이다. 구현하면서 달라지면 이 문서를 같은 커밋에서 고친다.

- SDK: `@anthropic-ai/claude-agent-sdk` **0.3.332**로 고정(`package.json`에 정확한 버전). Claude Code 바이너리는 SDK의 플랫폼 패키지에 든 2.1.332를 쓴다. Anthropic 서명(TeamIdentifier `Q6L2SF6YDW`)을 확인했다(2026-11-29).
- 인증: 사용자 본인의 구독 로그인(`claude auth login`). 앱은 토큰을 읽지도 저장하지도 않는다(`docs/architecture.md` §4).

## 1. 원칙

| # | 원칙 | 어떻게 지키나 |
|---|---|---|
| 1 | 쓰기는 한 길 | Claude의 편집도 `server/commands.ts`의 명령으로 지나간다. `ops`에 `actor = 'agent'`와 그 도구 호출의 id(`tool_use_id`)가 남는다. 따로 쓰는 길은 없다 |
| 2 | 글자만 나간다 | Claude Code의 내장 도구는 웹 검색과 웹 페이지 읽기만 준다(파일을 열 수 없다, §14). fitz 도구의 결과에 쪽 이미지 경로, PDF 경로, 상자 좌표가 없음을 테스트가 단언한다 |
| 3 | 쓰기 전에 묻는다 | Claude의 쓰기는 매번 "전 / 후"를 보여 주고 번역자가 허락한다. 미리 계산한 결과를 보여 주므로, 허락한 쓰기가 그 뒤에 실패하지 않는다 |
| 4 | 초벌까지만 | Claude는 `draft`로만 쓴다. `reviewed`·`final`인 단락을 고치면 `draft`로 내려간다. 올리는 것은 사람만 한다 |
| 5 | Claude의 말은 증거가 아니다 | 번역이 규칙(용어 표기 등)을 지켰는지는 앱이 검사하고 앱이 기록한다 |
| 6 | 서버만 Claude를 띄운다 | `server/agent/session.ts` 한 파일. 화면과 셸은 Claude를 시작하지 않는다 |

## 2. 구조

```
화면 (React)            서버 (Node)                         Claude Code (서버의 자식)
 Claude 패널  ⇄ WebSocket ⇄ live.ts ─ host.ts ─ session.ts ⇄ query()  ─ 모델
 책 화면      ⇄ HTTP      ⇄ answer.ts            tools.ts  ← MCP 도구 호출
                              └──── commands.ts (쓰기) / book.ts (읽기) ── 책 DB
```

| 파일 | 역할 |
|---|---|
| `server/agent/session.ts` | Claude Code를 시작하는 유일한 곳. SDK 옵션을 전부 여기서 명시한다(§3). 메시지의 뜻은 모른다 |
| `server/agent/tools.ts` | Claude가 쓰는 도구(프로세스 안 MCP 서버). 읽기는 `book.ts`, 쓰기는 `commands.ts` |
| `server/agent/host.ts` | 대화 하나당 세션 하나. 스트림을 접어 상태를 쥐고, 허락을 기다리는 질문을 보관한다 |
| `server/agent/records.ts` | 대화 목록과 턴 기록(`agent_conversation`, `agent_turn`) |
| `server/agent/keep.ts` | 대화 파일의 보관과 복원(Claude Code가 30일 지난 대화 파일을 지운다) |
| `server/live.ts` | WebSocket. 대화의 스냅샷과 변경분, 책의 변경 알림 |
| `shared/fold.ts` | SDK의 메시지를 대화 상태로 접는 순수 함수. 서버와 화면이 같은 함수를 쓴다 |
| `shared/live-protocol.ts` | WebSocket 메시지의 닫힌 목록(zod) |
| `app/src/components/chat-view.tsx`, `agent/` | 대화 화면: 대화, 입력창, 허락 카드. 자리를 모른다. 책 옆(`App`의 `<aside>`)이나, 책 대신 창의 가운데(사이드바의 Chat, 패널의 Open as a page)에 놓인다. 두 곳에 함께 놓이지 않는다: 가운데에 있으면 옆 패널은 열리지 않는다. 어느 대화인지와 쓰던 글은 `App`이 쥔다(`useChat`) |

- 책의 조회와 저장은 HTTP 그대로다. WebSocket은 대화와 알림만 싣는다.
- 화면은 스냅샷을 받은 뒤 같은 `fold`로 변경분을 접는다. 대화 도중에 연 창도 서버와 같은 상태에 닿는다.
- 책이 바뀌면(누가 썼든) 서버가 모든 창에 `changed`를 보내고, 화면은 보이는 것을 다시 불러온다.

## 3. 세션 옵션 (`session.ts`)

SDK의 기본값은 터미널용이라 앱에 맞지 않는 것이 여럿이다. 아래를 모두 명시하고, 코드에 이유를 주석으로 단다.

| 옵션 | 값 | 이유 |
|---|---|---|
| `pathToClaudeCodeExecutable` | SDK 플랫폼 패키지의 바이너리 | 어떤 바이너리를 쓰는지 앱이 정한다 |
| `systemPrompt` | fitz의 글(문자열): 앱의 규칙 + 번역가의 원칙(책의 `meta.translator_principles`, 없으면 앱의 기본) | 코딩 조수용 기본 글을 쓰지 않는다. 번역 조수다. 이어 가는 대화(resume)는 시작할 때의 프롬프트를 그대로 쓴다: resume에 준 `systemPrompt`는 쓰이지 않는다(2.1.332에서 측정, `docs/settings.md` §2.3) |
| `tools` | `["WebSearch", "WebFetch"]`. 모델 목록과 사용량만 묻는 Claude Code는 `[]` | 원칙 2: 파일 도구가 없다. 웹은 §14 |
| `mcpServers` | `{ fitz: createSdkMcpServer(…) }` 프로세스 안 | 도구가 서버의 명령 층을 직접 부른다 |
| `allowedTools` | 읽기 도구 | 읽기는 묻지 않는다 |
| `permissionMode` | `"default"` | 쓰기는 매번 묻는다 |
| `canUseTool` | 쓰기 도구 → 번역자에게 물음. 그 밖은 거절 | 원칙 3 |
| `settingSources` | `[]` | 사용자의 `~/.claude` 설정을 섞지 않는다 |
| `strictMcpConfig`, `skills`, `settings` | `true`, `[]`, 커넥터·자동 메모리·기본 스킬 끔 | `settingSources: []`만으로는 격리되지 않는다(프로토타입 실측) |
| `cwd` | Claude의 작업 폴더(빈 폴더) | 대화 파일의 위치를 정한다. 책과 PDF에서 떨어져 있다 |
| `includePartialMessages` | `true` | 글자가 오는 대로 보인다 |
| `extraArgs` | `{ "replay-user-messages": null }` | 번역자의 메시지가 uuid와 함께 되돌아온다(턴 기록의 열쇠) |
| `resume` | 세션 id | 이어 가기 |
| `model`, `effort`, `thinking` | 명시. 대화마다 고른 값. 새 대화는 마지막에 고른 값이나 설정에서 정한 값으로, 없으면 `claude-opus-5-5` / `medium`(`docs/settings.md` §2.2) | 기본값은 터미널의 선택이다 |
| `env` | 자기 환경에서 부모 Claude Code의 변수를 걸러 낸 것 | `env`는 환경 전체를 바꾼다. 로그인에 필요한 변수는 남긴다 |
| `hooks.Stop` | 함수 하나(SDK 콜백). 되돌려 보낼 글이 있으면 `{decision: "block", reason}`, 없으면 `{}` | §7. 물어볼 곳이 없으면 hook도 없다 |
| `hooks.UserPromptSubmit` | 함수 하나(SDK 콜백). 앱이 준 메모가 있으면 `additionalContext`로, 없거나 앱이 실패하면 `{}`(메시지는 그대로 간다) | §13. 물어볼 곳이 없으면 hook도 없다 |

**작업 폴더와 대화 파일**: 실제 앱은 `~/.fitz/agent`(작업 폴더)와 `~/.fitz/sessions`(보관)을 쓴다. 옛 대화 29개가 이 경로에 묶여 있다(계약 문서 §7). **개발과 테스트는 이 폴더를 쓰지 않는다**: 셸이 서버에 `agentDir`, `sessionsDir`을 알려 주고, 개발 실행은 `dev-data/agent`, `dev-data/sessions`다. 그래서 개발 중에는 옛 대화를 열 수 없다. 설치한 앱과 `FITZ_HOME=~/.fitz`로 띄운 앱은 실제 경로를 쓴다(`server/places.ts`).

## 4. 도구

| 도구 | 종류 | 하는 일 | 덩어리 |
|---|---|---|---|
| `book` | 읽기 | 제목, 저자, 장 목록 | 2 |
| `read` | 읽기 | 단락들(원문, 번역문, 상태, 버전). 분량 한도가 있고 `next`로 이어 읽는다 | 2 |
| `set_translation` | 쓰기 | 단락의 번역문 전체를 초벌로. `expectVersion` 필수. 한 줄이 한 블록이고 빈 줄은 버린다. 지금 번역과 같은 글이면 거절한다 | 4 |
| `edit_translation` | 쓰기 | 인용한 구절만 바꿈. 구절은 번역문에 글자 그대로 딱 한 번, 한 블록 안에 있어야 한다. 나머지 글과 표시는 그대로다 | 6 |
| `search` | 읽기 | 원문·번역문에서 글자 그대로 찾기. 최대 50개 단락과 전체 개수 | 6 |
| `glossary` | 읽기 | 용어마다 정해진 표기, 대체 표기, 종류 | 6 |

- 쓰기 도구는 `commands.ts`의 명령을 `{ actor: "agent", toolUseId }`로 부른다. `toolUseId`는 SDK가 도구 호출에 실어 주는 id이고 스트림의 `tool_use.id`와 같다.
- `expectVersion`은 `read`가 준 `version`이다. 묻기 전에 한 번, 쓸 때 트랜잭션 안에서 한 번 확인한다. 어긋나면 "그사이 바뀌었으니 다시 읽어라"가 Claude에게 간다.
- 묻기 전에 쓰기의 결과를 미리 계산한다(`previewWrite`: 지금 번역, 바뀔 번역, 지금 상태, 초벌로 내려가는지). 할 수 없는 쓰기(버전이 어긋남, 단락이 없음, 빈 글, 같은 글)는 이유와 함께 바로 거절하고 번역자에게 묻지 않는다.
- `set_translation`은 번역문 전체를 바꾸므로 기존 번역의 기울임 같은 표시는 사라진다. 일부만 고치는 `edit_translation`이 표시를 지킨다(2026-11-30의 사본에는 표시가 있는 번역문이 없다).
- 쓰기 도구 하나는 "무엇을 쓸지 계산하는 함수" 하나다(`tools.ts`의 `PLANS`). 미리보기와 쓰기는 모든 도구가 같은 함수를 쓰므로 어긋날 수 없다. 도구 이름은 `shared/live-protocol.ts`에 한 번만 적는다.
- `edit_translation`이 묻지 않고 거절하는 경우: 버전이 어긋남(가장 먼저 본다), 번역이 없음, 줄바꿈이 있음, 구절이 없음, 두 번 이상 나옴, 이 편집으로 블록이 비게 됨, 바꿔도 같은 글.
- 바꾼 뒤 같은 표시의 조각이 나란히 남으면 하나로 합쳐 저장한다. 편집기(ProseMirror)가 읽을 때 합치므로, 따로 두면 단락을 열었다 닫기만 해도 고친 것이 된다.
- 큰 결과는 Claude가 열 수 없는 파일로 빠지므로(25k 토큰 / 50k 글자), 읽기 도구는 분량을 나눈다.
- 댓글, 주석, 용어집 쓰기, 관계 도구는 그 명령이 생긴 뒤에 붙인다.

## 5. 대화

- 대화의 목록은 `agent_conversation`(id는 화면이 만든 uuid, `session_id`는 Claude Code의 것), 턴의 기록은 `agent_turn`(끝난 이유, 시간, 비용, 검사 결과)이다. 기존 책 DB에 이미 있는 표다.
- 대화의 내용은 Claude Code가 자기 대화 파일에 쓴다. 앱은 SDK의 `getSessionMessages`로 읽고, 파일을 직접 해석하지 않는다.
- 턴의 결과는 대화 파일에 없다. 그래서 턴이 끝날 때 `agent_turn`에 적고, 지난 대화를 읽을 때 합친다.
- 턴이 끝날 때마다 대화 파일을 `sessionsDir`에 복사하고, 원래 자리에서 사라졌으면 읽거나 이어 가기 전에 되돌려 놓는다.
- "여기부터 되돌리기": 고른 턴 이후 Claude의 편집을 새것부터 한 번에 되돌린다. 그 뒤에 같은 단락을 다른 편집이 건드렸으면 하나도 되돌리지 않는다. 번역자의 ⌘Z는 Claude의 편집을 되돌리지 않는다.
  - 2026-12-26부터 그 도구 호출의 카드에서 번역가가 한 답(Claude의 제안을 받기, 거절)도 같은 도구 호출 id로 `ops`에 남고, 대화의 것으로 함께 되돌린다(`docs/proposals.md` §4). 번역가의 ⌘Z와 ⌘⇧Z는 도구 호출 id가 없는 자기 편집만 다룬다. 그래서 카드로 받은 글도 지금처럼 대화에서만 되돌린다. `agentChanges`는 책을 바꾼 것만 돌려준다: Claude의 쓰기, 또는 제안을 받은 것. 제안과 그 거절은 책을 바꾸지 않는다.
  - 화면이 대화에서 그 턴 이후의 쓰기 도구 호출 id를 모아 HTTP 요청으로 보낸다: `agentChanges {toolUseIds}`(각 호출이 만든 편집과 아직 유효한지), `undoAgent {toolUseIds}`(한 번에 되돌리기, 막히면 409와 이유). 책에 대한 요청이므로 실시간 채널이 아니라 HTTP에 둔다.
  - 되돌린 쓰기는 대화에 "undone"으로 표시된다. 유효한 쓰기가 남은 턴에만 사용자 말 아래 "Undo changes"가 보이고, 그 턴부터 끝까지의 쓰기를 되돌린다.

## 6. 실시간 채널 (`/live`)

WebSocket 하나. 다른 요청과 같이 토큰(쿠키)·Host·Origin을 검사한다. 메시지는 닫힌 목록이고 받을 때 검증한다.

| 방향 | 메시지 | 덩어리 |
|---|---|---|
| 서버 → 화면 | `hello {protocol, bootId}` | 1 |
| 서버 → 화면 | `changed {opId, name, segmentIds, kind: do / undo / redo, actor}` | 1 |
| 화면 → 서버 | `start {convId}`, `open {convId}`, `send {convId, text, place?}`, `stop {convId}` (`place`: 번역가가 있는 곳, §13) | 3 |
| 서버 → 화면 | `snapshot {convId, state, …}`, `message {convId, message}`, `error {convId?, message}` | 3 |
| 서버 → 화면 | `ask {convId, ask: {toolUseId, tool, preview}}`, `asked {convId, toolUseId, decision}` (`cancelled`: 턴이 멈춰 물음이 거둬짐) | 4 |
| 화면 → 서버 | `answer {convId, toolUseId, decision: allow / deny}` (12-26까지는 `always`도), `mode {convId, mode: read / ask}` (`docs/proposals.md` §3) | 4 |
| 양쪽 | 대화 목록 | 5 |

- 화면은 끊기면 다시 붙고(0.5 → 1 → 2 → 5초), 다시 붙으면 스냅샷부터 받는다. `bootId`가 바뀌었으면 서버가 다시 뜬 것이므로 가진 것을 버린다.
- "늘 허락"은 그 대화 안에서만이다. Claude Code가 제안하는 방식은 설정 파일에 써서 대화보다 오래 남으므로 쓰지 않는다(실측: `suggestions`의 `destination`이 `localSettings`다). 호스트가 대화마다, 도구마다 따로 기억하고(`set_translation`을 늘 허락해도 `edit_translation`은 묻는다), 서버를 다시 띄우면 잊는다. 늘 허락한 뒤에도 쓰기마다 미리 계산은 한다.
- 물음은 스냅샷에도 들어 있다(`snapshot.asks`). 화면을 다시 열어도 답할 수 있다. 물음의 id는 도구 호출의 id다.
- 턴을 멈추거나 Claude Code가 끝나면 기다리던 물음은 거둬진다(`asked … cancelled`). 그 뒤의 답은 "더는 열려 있지 않다"는 오류를 받는다.

## 7. 검사 (6번 덩어리)

턴이 끝나려 할 때(Stop hook) 앱이 그 턴에 쓰인 단락을 검사한다. 어긴 것이 있으면 이유와 함께 되돌려 보내고(최대 3번), 판정은 `agent_turn.checks`에 앱이 적는다. Stop hook은 실패하면 그냥 통과시키므로(SDK의 설계) hook에 기대지 않는다.

검사는 읽기만 하는 함수다. 규칙은 하나에 파일 하나로 `shared/rules/`에 있다(2026-12-20). 규칙은 바뀐 단락(`Change`: 원문, 이전 번역, 지금 번역)과 책에서 읽을 것(`CheckView`: 용어집, 놓인 주석)만 받고 DB를 직접 읽지 않는다. 그래서 서버에서도, 화면에서도, 테스트에서도 같은 규칙이 같은 답을 낸다. `server/agent/checks.ts`는 책을 읽어 규칙에 넘기는 얇은 함수다. 규칙을 더하려면 `shared/checks.ts`에 실패의 종류를, `shared/rules/`에 파일을, `RULES`에 한 줄을 더한다. 실패의 종류마다 규칙이 없으면 컴파일되지 않는다. 규칙마다 등급이 있다: `invalid`(쓰지 않는다), `fix`(Claude에게 되돌려 보낸다), `note`(알리기만 한다). 지금의 두 규칙은 둘 다 `fix`이고, Claude가 고칠 수 있는 것이다.

| 규칙 | 어긴 것 |
|---|---|
| `term` | 원문에 용어집의 용어가 있는데 번역에 정해진 표기도 대체 표기도 없다(`shared/glossary-rule.ts`) |
| `note` | 번역문의 어떤 구절에 주석이 붙어 있었는데 그 구절이 없어졌다 |

- **그 턴에 새로 어긴 것만** 본다: 턴이 시작될 때의 번역에서 이미 어긋나 있던 것은 빼고 본다(2026-11-30 결정). 낱말 하나를 고친 턴에서 원래 있던 문제까지 고치라고 하면, 번역자가 일부러 쓴 표현을 Claude가 바꾸게 된다. 프로토타입은 지금의 번역만 봤다. 이날의 사본에는 이미 어긋난 용어가 4개 단락에 있다. 원래 있던 문제를 알려 주는 것은 편집기의 용어 경고가 할 일이다(아직 없음).
- 처음 번역한 단락은 용어를 모두 본다. 번역이 없는 단락에 남아 있는 주석 자리는 Claude가 잃은 것이 아니다.
- 주석 자리의 앞뒤 문맥은 보지 않는다. 프로토타입의 위치 찾기가 "못 찾음"이라고 하는 것은 번역문에 그 구절이 없을 때뿐이다.
- 단락이 그사이 없어졌으면 오류다. 검사하지 못한 것을 통과로 적지 않는다.
- **번역자가 그사이 고친 단락은 빼고 본다**(2026-11-30 결정): Claude가 마지막으로 쓴 버전과 지금 버전이 다르면 그 단락은 이제 번역자의 것이다.
- 되돌려 보내는 글은 어디가, 무엇이, 어떻게 하면 맞는지를 말하고, 맞게 쓴 것이면 그대로 두고 이유를 한 줄로 말하라고 한다.

**위키 규칙**(`shared/rules/wiki.ts`, 2026-12-20): 책 위키(아직 책에 저장하지 않는다)의 규칙도 같은 방식이다. 위키와 책 원문만 읽는 순수 함수다.

| 규칙 | 등급 | 어긴 것 |
|---|---|---|
| `cite-exists` | invalid | 근거가 없는 사실, 단락에 정확히 한 번 있지 않은 인용, 없는 단락이나 출처 |
| `link-exists` | invalid | 없는 항목을 가리키는 사실이나 문서, 없는 사실을 인용하는 문장 |
| `cite-every` | fix | 아무것도 인용하지 않거나, 그 항목에 관한 것이 아닌 사실을 인용하는 문서 문장 |
| `numbers` | fix | 근거(인용한 단락 전체, 바깥 출처 인용, 계산)에 없는 숫자를 가진 사실, 인용한 사실에 없는 숫자를 가진 문서 문장. "출처 필요" 꼬리표가 있는 사실은 뺀다 |
| `cites-this-book` | note | 이 책을 인용하는 출처를 근거로 쓴 사실 |

숫자는 `shared/rules/number-words.ts`가 읽는다: 영어 숫자 단어(eleven, twenty-seven, the nineteenth), 한국어 묶음(3만 1,755), 숫자와 단위(4 million), 날짜 앞의 달 이름(July 4). 6장 시험 자료에 돌리면 구조 규칙은 아무것도 찾지 않고(시험 검사기와 같다), `numbers`는 5건을 찾는다. 모두 실제 빈틈이다: 인용한 단락에 없는 숫자 3건, 계산이 없는 계산 날짜 1건, 반올림이 계산과 다른 1건.

**승인 전에도 같은 규칙을 돌린다**(2026-12-20). 번역 쓰기를 번역자에게 묻기 전에 같은 규칙으로 검사한다(`checks.ts`의 `checkWrite`). 비교 기준은 그 턴이 시작될 때의 번역이어서, 카드와 턴 끝이 같은 말을 한다. 찾은 것은 물음에 실려 가고(`Ask.findings`, 찾은 것이 있을 때만 있다), 카드가 판정과 같은 문장으로 보여 준다. 번역자는 고칠 것을 알고 승인하거나 거절한다. "늘 허락"한 도구는 카드가 없으므로 이 검사도 건너뛴다. 그 경우는 턴 끝 검사가 잡는다. 검사가 깨지면 카드는 찾은 것 없이 묻고(쓰기를 막지 않는다), 턴 끝이 "검사 못 함"을 적는다. `invalid` 등급의 규칙은 아직 없다. 생기면 카드 없이 거절하는 길을 그때 만든다.

**언제 되돌려 보내나**(`host.ts`의 `checkTurn`): 새로 어긴 것이 있고, 3번이 안 됐고, 되돌려 받은 뒤 Claude가 다시 썼을 때. 다시 쓰지 않았으면(이대로가 맞다고 하거나, 번역자가 고치는 쓰기를 거절했으면) 남은 것은 번역자의 몫이다. 쓴 것이 없는 턴은 바로 끝난다.

**판정**(`shared/checks.ts`, `agent_turn.checks`에 프로토타입과 같은 모양): `checked`는 본 단락, `rounds`는 검사마다 찾은 것이고 마지막이 판정이다. `versions`는 본 단락마다 검사할 때의 버전이다(2026-12-20부터, 그전 판정에는 없다). `error`가 있으면 검사하지 못한 것이고, 통과가 아니다.

| 턴 | 판정 |
|---|---|
| 쓴 것이 없음, 번역자가 멈춤, 쓴 단락을 모두 번역자가 고침 | 없음(NULL) |
| 검사했고 끝나도 된다고 함 | 마지막 검사에서 찾은 것(없으면 통과) |
| 검사하다 오류 | `error: "could not check: …"` |
| 쓴 뒤 검사 없이 끝남(되돌려 받은 뒤 오류로 끝난 것도) | `error: "the turn ended before it could be checked"` |
| 저장된 판정을 읽을 수 없음 | `error: "the verdict kept for this turn could not be read"` |

화면은 턴 아래에 판정을 그린다(`turn-verdict.tsx`): 통과는 한 마디(`Checked ¶5 · sent back once`), 남은 것은 눌러야 보이게 숨기지 않고 한 줄씩, 검사 못 함은 이유와 함께. 그 턴의 쓰기를 모두 되돌렸으면 책에 없는 글에 대한 판정이므로 감춘다. 본 단락이 그 뒤에 바뀌었으면(지금 버전이 `versions`와 다르거나 단락이 없어졌으면) 판정 아래에 "¶5 has changed since it was checked"라고 한 줄 덧붙인다. 판정은 그때의 글에 대한 것이기 때문이다. 지금 버전은 `segmentVersions` 요청으로 받고, 책이 바뀔 때마다 다시 받는다.

턴은 `result`로 끝난다. 보낸 때가 아니라 그때 다음 턴의 기록을 새로 시작한다(턴 도중에도 보낼 수 있다). 판정은 Claude Code의 말이 아니라서 접기가 모르고, 호스트가 턴 항목에 채운 뒤 화면에는 스냅샷을 한 번 더 보낸다.

## 8. 실측해서 지킬 것

프로토타입이 SDK 0.3.302 / Claude Code 2.1.302에서 잰 것을 0.3.332 / 2.1.332에서 다시 쟀다(2026-11-29, `server/agent/record.ts`의 녹화). 아직 재지 않은 것은 그 덩어리에서 잰다.

| 사실 | 대응 | 0.3.332 |
|---|---|---|
| `settingSources: []`만으로는 사용자의 커넥터·스킬·자동 메모리가 들어온다 | §3의 세 옵션을 함께 | ✅ 세 옵션을 주면 도구는 fitz의 것뿐이다(`init.tools`). 기본 스킬 셋(design, doctor, plugin-authoring)의 이름은 `init.skills`에 여전히 나오지만, 내장 도구가 없어서 부를 수단이 없다 |
| `env`는 환경 전체를 바꾼다. 부모 Claude Code의 변수가 새어 든다 | 걸러서 넘긴다(`ownEnv`) | ✅ 거른 환경으로 구독 로그인이 된다(`apiKeySource: "none"`) |
| `allowedTools`의 도구는 `canUseTool`을 지나지 않는다 | 읽기 도구만 넣는다 | ✅ SDK가 세션마다 `CLAUDE_SDK_CAN_USE_TOOL_SHADOWED` 경고로 직접 알린다. 의도한 것이다 |
| 대화 파일에는 `result`가 없다. `getSessionMessages`는 구조화된 도구 결과를 주지 않는다 | 턴 기록을 따로 둔다. 도구 결과는 글에서 다시 읽는다(실시간도 같은 방식으로 읽어 둘이 같다) | ✅ |
| 멈추면 `terminal_reason: "aborted_streaming"`, `is_error: true` | 오류가 아니라 "멈춤"으로 접는다 | ✅ `subtype`은 `error_during_execution`. 파일에는 Claude Code의 메모 `[Request interrupted by user]`가 번역자 메시지 자리에 글 블록으로 남는다(번역자의 말이 아니므로 접지 않는다) |
| `result.total_cost_usd`는 프로세스의 누적값이다 | 턴의 비용은 직전 값과의 차이 | ✅ |
| `result.user_message_uuid`가 그 턴을 시작한 메시지를 가리킨다 | 턴 기록의 열쇠 | ✅ `replay-user-messages`를 켜면 번역자 메시지가 같은 uuid로 되돌아온다(`isReplay: true`) |
| `init`은 턴마다 온다 | 세션 id와 모델을 그때마다 받아도 같다 | ✅ (새로 잼) |
| 끝난 블록 하나마다 `assistant` 메시지가 하나 온다 | 그 블록이 쓰이던 글의 자리를 차지한다 | ✅ (새로 잼) |
| 허락 목록에 없는 도구는 쓸 때마다 `canUseTool`이 불린다(`permissionMode: "default"`) | 쓰기 도구는 허락 목록에 넣지 않는다 | ✅ (4번에서 잼) 옵션에 `toolUseID`, `requestId`, `mcpServer: {name: "fitz", source: "sdk"}`, `suggestions`가 온다 |
| 물음의 `toolUseID` = 스트림의 `tool_use.id` = 도구가 받는 `extra._meta["claudecode/toolUseId"]` | 편집을 그 id로 기록한다(`ops.tool_use_id`). 대화의 도구 항목에서 편집을 찾아 되돌릴 수 있다 | ✅ (4번에서 잼) 셋이 같다 |
| 거절하면 거절의 글이 `is_error: true`인 도구 결과로 Claude에게 간다 | 도구 항목이 "error"로 접힌다. 턴은 정상으로 끝난다 | ✅ (4번에서 잼) |
| 이어 가기(`resume`)는 지난 메시지를 다시 보내지 않는다 | 지난 대화는 따로 읽어 접는다 | ✅ (5번에서 잼) 세션 id도 그대로다. 비용의 누적값은 Claude Code가 저장해 둔 값부터 이어진다(턴들의 합보다 조금 커서, 이어 간 첫 턴의 비용이 그만큼 크게 잡힐 수 있다) 2026-12-03 다시 잼: 쓰지 않아 닫은 프로세스를 같은 세션으로 다시 열어도 같다(세 턴의 누적 0.00172 → 다시 연 뒤 한 턴 0.00192, 새로 시작했다면 0.001 안팎). 그래서 놀고 있는 프로세스를 닫아도 비용 계산은 그대로 맞다 |
| 놀고 있는 Claude Code는 스스로 끝나지 않는다(하나에 약 225MB) | 턴이 끝나 `idle`이고 묻는 것이 없으면 10분 뒤 앱이 끝낸다(`host.ts` `IDLE_MS`, 끝내는 길은 앱을 끌 때와 같은 `close()`). 다음 메시지는 끝나기를 기다렸다가 같은 세션으로 다시 연다 | ✅ (2026-12-03 실제 Claude Code로 잼, 쉬는 시간 3초) 끝난 뒤 서버의 자식 프로세스 0개, 다시 연 세션은 같은 id이고 앞의 대화를 기억한다. 이어 간 턴의 비용은 그 턴만큼 |
| 멈춘 뒤에도 세션은 산다 | 다음 메시지를 그대로 보낸다 | ✅ (5번에서 잼) |
| 턴 도중에 보낸 메시지 | 되돌아온 메시지의 uuid로 턴을 가른다 | 답을 쓰는 중에 보낸 것은 기다렸다가 자기 턴이 된다(5번에서 잼). 도구를 쓰는 중에 보낸 것은 그 턴에 합쳐진다(2026-12-04 잼, §13): 파일에 `queued_command`로 남고, 되돌아온 메시지는 자기 uuid의 글이며, `result`는 턴 끝에 하나, `user_message_uuid`는 턴을 시작한 메시지다 |
| Stop hook은 턴이 끝나려 할 때마다 불린다. 도구를 안 쓴 턴에도 | 그 턴에 쓴 것이 없으면 볼 것도 없다 | ✅ (6번에서 잼) |
| `block`이면 같은 턴이 이어지고 `result`는 끝에 하나다. 이어진 턴의 끝에 다시 불린다 | 되돌려 보낸 횟수는 앱이 센다 | ✅ (6번에서 잼) `user_message_uuid`는 턴을 시작한 번역자의 메시지 그대로다 |
| 되돌려 보낸 글은 스트림에 `isSynthetic: true`인 `user` 메시지로 온다. 내용은 글 블록이고 `Stop hook feedback:`으로 시작한다. `getSessionMessages`에는 나오지 않는다(파일에는 `isMeta`로 있다) | 글 블록인 `user` 메시지는 접지 않으므로 번역자의 말로 보이지 않는다. `fold.ts`를 고칠 것이 없었고 테스트로 지킨다 | ✅ (6번에서 잼) |
| hook이 던지면 턴은 `completed`로 끝난다. 흔적은 Claude Code의 stderr뿐이다. SDK의 `onFailure: "block"`은 Stop에서 무시된다 | hook에 기대지 않는다. 앱이 잡아서 "검사 못 함"으로 적는다 | ✅ (6번에서 잼) |
| 번역자가 답을 쓰는 중에 멈추면 불리지 않는다 | 멈춘 턴에는 판정이 없다 | ✅ (6번에서 잼). hook이 도는 중에 멈추는 경우는 재지 않았다: 검사가 동기 함수라 겹칠 수 없다 |
| 쓰기 알림(`wrote`)은 도구 호출 안에서 불리므로 hook보다 먼저다 | 스트림을 기다리지 않는다 | ✅ (6번에서 잼) |
| 되돌려 받은 Claude(Haiku)가 `edit_translation`으로 그 낱말만 고친다. 번역자가 정해 준 표현이면 고치지 않고 이유를 말한다 | 다시 쓰지 않았으면 또 되돌려 보내지 않는다 | ✅ (6번에서 잼) 장면 `check`, `leave` |
| 로그인이 없으면 `assistant.error: "authentication_failed"` | 화면에 로그인 안내 | ✅ (5번에서 잼) 글은 "Not logged in · Please run /login", `result`는 `api_error`. 안내 화면은 2026-12-03에 생겼다: 패널이 `claude auth status`로 묻고(두 값만 읽음), 로그아웃이면 카드와 Sign in(터미널에서 Claude Code 자신의 `auth login`)을 보이고 보내기를 막는다. `<synthetic>` 글은 Claude의 말로 접지 않고, 턴의 이유는 오류 코드다(녹화 `nologin`, 비용 0). 인증 오류로 끝난 턴의 프로세스는 바로 끝낸다 |

- 녹화는 일곱이다: `talk`(두 턴, 읽기 도구), `stop`(멈춤), `write`(두 턴, 턴마다 쓰기 하나를 허락), `refuse`(쓰기를 거절), `edit`(구절 바꾸기를 허락), `check`(되돌려 받고 고침), `leave`(되돌려 받았지만 번역자의 말이라 둠).
- 가짜 세션(`stub-session.ts`)은 녹화 속 쓰기를 Claude Code처럼 묻고, 허락되면 실제로 쓴다. 턴의 끝에서는 Claude Code가 물은 자리에서 `stop`을 부르고, 녹화와 다른 답이면 오류다. 그래서 쓰기 녹화를 재생하는 테스트는 녹화할 때와 같은 지어낸 책으로 한다(브라우저 테스트의 `inventedBook`).
- 녹화에는 구독 사용량이 담긴 `rate_limit_event`를 넣지 않는다. 이 맥의 경로는 지워서 저장한다.
- 녹화는 지어낸 글로 만든 작은 책(`server/agent/fixture-book.ts`)으로 한다. 실제 책의 글은 리포에 들어가지 않는다.

## 9. 테스트

| 층 | 방법 |
|---|---|
| `fold` | 녹화한 실제 세션(`server/agent/fixtures/*.jsonl`)으로. 손으로 만든 메시지만으로 하지 않는다. "지난 대화로 읽은 상태 = 실시간으로 접은 상태"를 계속 단언한다 |
| `host`, `/live` | 녹화를 재생하는 가짜 세션으로. 비용이 들지 않는다 |
| 도구 | 실제 책의 사본으로. 결과에 이미지·PDF 경로와 좌표가 없음 |
| 화면 | 브라우저 테스트. 가짜 세션을 쓰는 서버로 |
| 진짜 Claude | 선택해서 돌리는 테스트 하나(가장 싼 모델). `pnpm check`에는 넣지 않는다 |
| 격리 | 테스트는 자기 설정 폴더와 작업 폴더를 쓰고, 끝난 뒤 실제 `~/.claude`와 `~/.fitz`가 그대로인지 단언한다 |

## 10. 순서

덩어리마다 테스트를 먼저 쓰고 커밋을 나눈다.

| # | 덩어리 | 끝났다는 확인 |
|---|---|---|
| 0 | 이 문서와 SDK 고정 | 문서 커밋. 바이너리 서명과 로그인 확인 |
| 1 | 실시간 채널: `/live`, `changed`, 화면의 재접속 | 한 창이 고치면 다른 창에 바로 보인다 |
| 2 | 세션과 접기: `session.ts`, `book`·`read`, `fold`, 녹화 | 녹화로 접기 테스트. §8 표를 채움 |
| 3 | 대화: `host`, 기록, Claude 패널 | 책에 대해 묻고 답을 받는다. 다시 붙어도 이어진다. **끝남(2026-11-29)**: 패널은 머리줄의 Claude 버튼이나 ⌘L로 여닫는다. 창마다 대화 하나(id는 `sessionStorage`). 답은 아직 꾸밈 없는 글이다 |
| 4 | 쓰기와 허락: `set_translation`, 허락 카드, 여기부터 되돌리기 | Claude가 한 단락을 옮기고, 허락하면 화면에 바로 보이고, 되돌려진다. **끝남(2026-11-29)** |
| 5 | 지난 대화: 목록, 다시 읽기, 보관과 복원 | 앱을 껐다 켜도 대화가 열리고 이어진다. **끝남(2026-11-30)**: 개발 중에는 프로토타입의 대화 29개가 목록에는 있지만 열리지 않는다(대화 파일이 `~/.fitz/agent`에 묶여 있다) |
| 6 | 검사와 도구: Stop hook, `edit_translation`, `search`, `glossary` | 용어 표기를 어긴 번역이 되돌려 보내진다. **끝남(2026-11-30)** |

**진짜 Claude로 확인한 것과 하지 않은 것**(2026-11-30): SDK의 동작과 일곱 장면은 진짜 Claude Code로 녹화했다(Haiku). 앱 전체는 사용자가 개발용 사본으로 직접 써 보고 전반적으로 좋다고 했다. 어느 항목까지 봤는지는 듣지 못했으므로, 아래 둘은 확인하지 못한 것으로 둔다: 실제 한글 입력기로 조합 중 Enter, 앱 전체에서 검사가 되돌려 보내 카드가 한 번 더 뜨는 것. 선택해서 돌리는 진짜 Claude 테스트(§9)는 아직 없다.

## 11. 뒤로 미루는 것

| 무엇 | 언제 |
|---|---|
| 댓글 쓰기 도구 | 댓글 기능을 옮긴 뒤(미룸, 2026-12-02). 용어집(`set_glossary_term`)과 주석(`add_translator_note`, `set_note`) 쓰기 도구는 2026-12-03에 생겼다: 매번 허락, Claude가 읽은 값(표기·버전·본문)을 함께 보내 그사이 바뀌면 거절, 녹화 `term`·`note`. 위키 바구니에 넣는 `add_finding`은 2026-12-26에 생겼다: 묻지 않음(바구니가 곧 기다리는 목록), 책의 규칙과 모드를 따름(`docs/wiki-inbox.md` §2) |
| 리뷰·오탈자 작업과 제안 | 그 뒤 |
| 모델과 노력 수준 바꾸기, 세션 미리 데우기, 대기 메시지, 맥락 사용량 | 대화가 선 뒤 |
| 웹 검색 | 됐다(2026-12-17, §14): 검색과 페이지 읽기, 묻지 않고 기록한 뒤 간다 |
| AI 출구 기록(`docs/architecture.md`의 0단계) | 됐다(2026-12-03, §12) |
| 저녁 퀴즈(Session) | 따로 |
| 답의 마크다운 꾸밈 | 됐다(2026-12-04): react-markdown + remark-gfm(`~` 하나는 취소선 아님) + remark-breaks. 그림은 받아 오지 않고 HTML은 글자로. `docs/agent-messages.md` §5 |
| 패널이 닫혀 있을 때 Claude가 묻거나 일하는 중임을 머리줄 버튼에 표시 | 됐다(2026-12-06): 버튼 모서리의 점(`panel-button.tsx`). 일하는 중은 회색으로 천천히 깜빡이고, 답을 기다리면 주황. 닫힌 동안만 `open`으로 엿보고(`useClaude`의 `create: false`, 대화를 만들지 않음), 서버가 가진 것으로 확인된 대화만 엿본다(`useChat`의 `known`): 없는 대화의 `open`은 그 대화의 오류로 돌아와, 그 사이 열린 패널에 보이기 때문이다 |

## 12. AI 출구

책의 원문 PDF와 쪽 이미지는 모델로 나가지 않는다(출판 계약). 이 약속을 정책이 아니라 코드와 기록으로 지킨다. 세 겹이고, 셋 다 같은 입력이면 늘 같은 결과를 내는 규칙이다. 내용을 보고 "나쁜 것"을 찾아내는 필터는 쓰지 않는다.

| 겹 | 무엇 | 어디 | 테스트 |
|---|---|---|---|
| ① 능력 | Claude Code의 도구는 웹 검색과 페이지 읽기 둘뿐이고(§14), MCP 서버는 `fitz` 하나뿐이다. 사람의 `~/.claude`, claude.ai 커넥터, 자동 메모리, 내장 스킬은 꺼져 있다. Claude Code의 트래픽은 대화에 필요한 것뿐이다(`CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`: 텔레메트리, 오류 보고, 업데이트 없음) | `session.ts`의 `sessionOptions` | `session.test.ts`가 설정을 고정한다 |
| ② 형태 | 도구 9개의 답은 저마다 정해진 필드(`OUTPUTS`, zod `strictObject`, 글자와 수만)로만 나간다. 내용 블록은 `text` 하나뿐이다. 맞지 않는 답과 뜻하지 않은 실패는 나가지 않고, 늘 같은 문구("fitz could not answer this…")만 간다. 실패의 내용(경로가 들어 있을 수 있다)은 로그로만 간다. `RequestError`는 fitz가 Claude에게 일부러 하는 말이라 그대로 간다 | `tools.ts`의 `result()`, `answer()` | 읽기·쓰기 도구의 실제 답이 통과하고, 좌표·경로 필드는 거절된다 |
| ③ 기록 | 번역가의 메시지, 그와 함께 가는 있는 곳의 메모(§13), 도구의 답, Claude의 웹 검색과 페이지 읽기(§14)는 나가기 전에 책의 `agent/egress.jsonl`에 한 줄씩 남는다: 시각, 대화, 종류, 도구, 도구 호출 id, 바이트 수, SHA-256. 글은 남기지 않는다(Claude Code의 대화 파일에 있고, 해시로 맞춰 본다). 기록하지 못하면 보내지 않는다 | `egress.ts`, `host.ts`의 `send`, `tools.ts`의 `answer()` | `egress.test.ts`, 호스트와 도구 테스트 |

메시지는 SDK hook(`UserPromptSubmit`)이 아니라 `host.send()`에서 기록한다. 번역가의 말은 그 한 곳으로만 들어가고, 그곳은 이 앱의 코드다.

나가는 것(의도한 것): 문단의 원문과 번역, 주석, 용어집, 책·장 제목, 쪽 번호, 문단 id와 버전, 검색 결과 앞뒤 40자, 번역가의 메시지, 번역가가 있는 곳의 메모(장 제목과 id, 화면의 단락 범위, 있는 단락, 그 단락에 실제로 있는 고른 글자, §13), 시스템 프롬프트. 웹으로는 Claude가 쓴 검색어와 연 페이지의 주소, 그 페이지에 던진 질문(§14).

막지 않는 것: 번역가가 메시지에 직접 붙여 넣은 글(기록은 된다). Anthropic에 닿은 뒤의 처리는 사용자 구독의 약관을 따른다.

Claude Code가 스스로 붙이는 것(앱이 보내지 않고, `egress.jsonl`에도 없다): 로그인한 Claude 계정의 이메일 주소. 대화마다 "The user's email address is …"라는 메모(`session_context` 첨부)로 모델에게 간다. 2026-12-04 녹화(§13)의 대화 파일에서 보았다. 받는 곳은 그 계정을 가진 Anthropic이다. 끄는 설정이나 SDK 옵션은 없다. Claude Code 2.1.332의 코드에서 넣지 않는 경우는 둘뿐이다: `ANTHROPIC_UNIX_SOCKET`이 있을 때(API와 통하는 길 자체를 바꾸는 내부용), 그리고 내부 기능 플래그. 둘 다 앱이 쓸 것이 아니므로 막지 않는다. Claude Code를 올릴 때 다시 본다.

진짜 Claude Code로 확인했다(2026-12-04, 개발 사본). essential-traffic 모드에서 로그인과 대화가 되고(7초, 오류 없음), `book`과 `read` 도구가 오갔다. `egress.jsonl`에는 메시지 하나와 도구 답 둘이 남았고, 글은 남지 않았다. 메시지의 해시는 보낸 글의 SHA-256과 같았다. e2e는 녹화를 재생하므로 이것을 보지 않는다. Claude Code를 올릴 때 다시 한 번 대화해 본다.

## 13. 번역가가 있는 곳

"이거 번역해 줘"의 "이거"를 Claude가 알 수 없었다(2026-12-04): 패널은 쓴 글만 보냈다. 이제 메시지마다 번역가가 책의 어디에 있는지를 짧은 메모로 붙인다. 장, 화면에 보이는 단락의 범위, 편집하거나 글자를 고른 단락과 그 글자다. 본문은 붙이지 않는다. Claude가 `read`로 읽는다(시스템 프롬프트가 앞뒤와 함께 읽으라고 하고, 쓰려면 버전이 필요하다).

```
화면: 마지막에 있던 곳(편집 시작, 글자 고름) + 보이는 단락 ─▶ send {text, place}
서버: place를 책으로 확인해 메모를 만든다(place.ts) ─▶ 메시지와 짝지어 대기열 ─▶ session.send(text)
Claude Code: UserPromptSubmit hook ─▶ 대기열에서 같은 글의 메모를 꺼내 기록하고 additionalContext로
```

- 화면은 id와 고른 글자만 보내고, 서버는 그것을 믿지 않는다. 없는 장·단락은 빼고, 고른 글자가 그 단락에 없으면 글자를 뺀다.
- 패널을 누르면 편집이 끝나고(`segment-editor.tsx`의 blur) 고른 글자도 풀린다. 그래서 화면은 보낼 때 DOM을 읽지 않고, 마지막에 있던 곳을 그때그때 적어 둔다.
- 메모의 기록(`egress.jsonl`, §12)은 hook 안에서 나가기 직전에 한다. 기록하지 못하면 메모 없이 메시지만 간다.

**고르지 않은 길**: 메시지 글에 덧붙이기(패널, 대화 이름, 다시 읽은 대화에 보인다), 메시지를 블록 배열로 보내기(`fold.ts`가 번역가의 말로 접지 않는다), 턴마다 시스템 프롬프트 바꾸기(세션 중에는 바뀌지 않고 캐시가 깨진다), Claude가 부르는 도구(부르지 않고 되묻는 것이 이번 문제였다).

**실측**(SDK 0.3.332 / Claude Code 2.1.332, 2026-12-04, Haiku·low, 지어낸 책, `.context/measure-place.ts`):

| 사실 | 대응 |
|---|---|
| 스트리밍 입력으로 보낸 메시지마다 `UserPromptSubmit` SDK hook이 불린다. `init`보다 먼저다. `prompt`는 보낸 글 그대로이고 `source`는 오지 않는다 | hook이 `prompt`로 짝을 찾는다 |
| 메모는 대화 파일에 `attachment`(`hook_additional_context`)로 남는다. 되돌아온 메시지는 그대로 글 하나이고, `getSessionMessages`에는 메모가 나오지 않는다 | `fold.ts`는 고칠 것이 없다. 패널과 다시 읽은 대화에는 번역가의 말만 보인다 |
| 도구를 쓰는 중에 보낸 메시지에도 불린다(같은 `prompt_id`). 메시지는 그 턴에 합쳐지고 메모도 함께 간다 | 대기열은 보낸 순서대로, 같은 글이면 먼저 보낸 것부터 |
| 이어 가기(`resume`) 뒤에도 지난 메모는 대화에 남는다. 메모 없이 "처음에 어느 단락이었지?"에 ¶3이라고 답했다 | 메모를 다시 보낼 필요가 없다 |
| 메모와 고른 글자만으로 Claude가 되묻지 않고 ¶5를 답했다 | |
| "¶3의 번역에 있다"고 했는데 ¶3에 번역이 없자 Haiku가 헷갈려 했다 | 메모는 무엇을 하는 중인지 분명히 쓴다(번역이 아직 없으면 그렇다고) |

**순서**

| # | 덩어리 | 끝났다는 확인 |
|---|---|---|
| 0 | 실측과 이 절 | 위 표. **끝남(2026-12-04)** |
| 1 | 메모: `shared/live-protocol.ts`의 `Place`, `server/agent/place.ts`의 `describePlace` | 단위 테스트. **끝남(2026-12-04)**: 모르는 장은 메모 없음, 장에 없는 단락은 그 줄을 뺌, 그 쪽 글에 없는 글자는 글자만 뺌. 고른 글자는 1000자까지(`PLACE_WORDS`) |
| 2 | 세션: `session.ts`의 `context` 콜백과 hook, 시스템 프롬프트 한 줄, 가짜 세션이 hook을 부름, 녹화 `place` | `session.test.ts`, 녹화. **끝남(2026-12-04)**: 녹화 `place`(Haiku)에서 Claude가 묻지 않고 ¶3을 읽어 답하고, 고른 글자로 ¶5를 답했다. 메모는 스트림에도 다시 읽은 대화에도 나오지 않는다(`fold.test.ts`) |
| 3 | 서버: `send`의 `place`, `host.ts`의 대기열과 기록(`egress` 종류 `context`), §6·§12 | 호스트·live 테스트. **끝남(2026-12-04)**: 메모는 메시지를 기록한 뒤 대기열에 들어가고, Claude Code가 그 메시지를 받을 때 꺼내져 기록된 뒤 간다. 같은 글은 보낸 순서대로, 한 번만. Claude Code가 끝나면 남은 메모는 버린다. `place`는 선택 항목이라 `PROTOCOL_VERSION`은 그대로다 |
| 4 | 화면: `selection-bar`의 `onChoose`, `chapter-view`의 `onPlace`, `App`이 쥐고 패널이 보낸다 | e2e 하나: 편집한 단락의 id가 나간다. **끝남(2026-12-04)**: `e2e/claude-place.spec.ts`(지어낸 책, 녹화 `place`)에서 ¶3을 편집하다 패널로 가서 보내면 ¶3이, ¶5의 낱말을 고르고 보내면 그 낱말이 나간다(5번 반복 통과). 보이는 단락은 보낼 때 `app/src/lib/on-screen.ts`가 잰다(`docs/view-state.md`의 "보이는 맨 위 단락"도 이것을 쓴다). 번역 화면에서만 보낸다: 검수·용어집 화면에서는 위치가 없다 |

## 14. 웹

Claude는 책이 전제하고 말하지 않는 것(사람, 곳, 사건, 인용의 출처, 이름이나 작품이 한국어로 이미 어떻게 알려져 있는지)을 웹에서 찾아볼 수 있다. Claude Code가 가진 두 도구를 그대로 쓴다. 다른 검색 서비스는 붙이지 않는다.

| 도구 | 무엇이 어디로 가나 |
|---|---|
| `WebSearch` | 검색어(와 Claude가 고른 도메인 제한)가 Anthropic의 서버 쪽 검색으로 간다. 결과는 제목, 주소, 본문 일부 |
| `WebFetch` | 이 맥의 Claude Code가 그 주소를 직접 받아 온다. 페이지 글은 Claude Code가 작은 모델에 질문(`prompt`)과 함께 넘기고, Claude는 그 답만 받는다. 긴 페이지는 `offset`으로 이어 읽는다 |

- **묻지 않는다.** 읽기처럼 대화를 끊지 않는다. 대신 패널에 줄 하나로 보인다: "Searched the web for “…”", "Read en.wikipedia.org"(`tool-call.tsx`). 줄을 열면 검색어나 주소와 받은 답이 있다.
- **기록한 뒤 간다.** 둘은 `allowedTools`에 넣지 않아 쓸 때마다 `canUseTool`에 온다. `host.ts`의 `asking`이 Claude가 준 입력 그대로를 `egress.jsonl`에 `kind: "web"`으로 남기고 허락한다(바이트 수와 SHA-256, 글은 남기지 않는다). 기록하지 못하면 거절한다.
- **이 맥과 그 네트워크의 페이지는 읽지 않는다**(`web.ts`의 `webRefusal`): http·https가 아닌 주소, `localhost`·`*.localhost`·`*.local`, 숫자로 쓴 내부 주소(127/8, 10/8, 172.16/12, 192.168/16, 169.254/16, 100.64/10, 0/8, `::1`, `fc00::/7`, `fe80::/10`, 그 IPv4가 든 IPv6). 이 맥에서 도는 다른 서버(개발용 Vite 등)가 무엇을 내주는지 fitz는 모른다. 어떤 형태로 쓴 주소든 URL 파서가 정규형으로 바꾼 뒤 판단한다(`127.1`, `2130706433`, `0x7f000001` → `127.0.0.1`). 막지 못하는 것: 공개 이름이 내부 주소로 풀리는 경우(DNS). fitz 서버 자체는 실행마다 바뀌는 토큰이 있어야 답한다.
- **시스템 프롬프트**가 언제 쓰는지 말한다: 책 밖의 것을 찾을 때, 검색어는 책의 문장이 아니라 몇 낱말로, 찾은 것은 출처와 함께 아는 것과 구별해서. 이미 있던 대화는 시작할 때의 프롬프트를 그대로 쓰므로(§3) 이 말을 모른다. 그래도 도구는 쓸 수 있다.

**실측**(SDK 0.3.332 / Claude Code 2.1.332, 2026-12-17, Haiku·low, `.context/probe-web.ts`, 녹화 `web`):

| 사실 | 대응 |
|---|---|
| `permissionMode: "default"`에서 `allowedTools`에 없는 `WebSearch`와 `WebFetch`는 둘 다 `canUseTool`에 온다. `suggestions`는 `WebSearch` 전체, `WebFetch`는 `domain:<호스트>` 허락 규칙이다 | 여기서 기록하고 허락한다. 규칙은 쓰지 않는다(설정 파일을 읽지 않는다) |
| `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`에서도 `WebFetch`가 된다(en.wikipedia.org, 3.3초, 200) | 꼭 필요한 통신만 하는 설정을 그대로 둔다 |
| `localhost`와 점 없는 이름은 Claude Code가 스스로 거절한다. `http://127.0.0.1:…`은 https로 바꿔 접속을 시도했다 | 숫자 주소는 fitz가 막는다 |
| 검색 결과는 도구 결과의 글(`Web search results for query: …` 뒤에 `Links: [...]`)로 온다. `WebFetch`의 결과는 작은 모델의 답이고, 긴 페이지면 끝에 `offset`으로 이어 읽으라는 메모가 붙는다 | `fold.ts`는 고칠 것이 없다 |
| 녹화 `web`: 검색 하나(`allowed_domains: ["en.wikipedia.org"]`), 페이지 하나, 답에 출처 주소. 3턴, 20초, $0.018 | `host.test.ts`, `e2e/claude-web.spec.ts`가 재생한다 |

