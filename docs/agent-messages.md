# Claude가 보내는 메시지 — 무엇이 오고, 무엇을 보여주나 (2026-12-04)

조수 패널(`app/src/components/claude-panel.tsx`)에 AI Elements 컴포넌트를 입히기 전에, Claude Agent SDK가 보내는 메시지를 모두 확인했다. 이 문서는 그 결과다. 화면은 SDK 메시지를 직접 그리지 않는다. `shared/fold.ts`가 메시지를 대화 항목(`Item`)으로 정리하고, 화면은 그 항목을 그린다. 그래서 컴포넌트는 항목 종류에 맞춰 입힌다.

**출처.**
- SDK 정의: `@anthropic-ai/claude-agent-sdk` 0.3.332의 `sdk.d.ts`, `SDKMessage` 유니언(40종).
- 실제로 온 것: `server/agent/fixtures/*.jsonl`. 실제 Claude와 나눈 대화 10개를 녹화한 것이다(talk, write, edit, check, leave, note, term, refuse, stop, nologin).
- 이 앱의 세션 설정(`server/agent/session.ts`): `tools: []`, `settingSources: []`, fitz MCP 도구만, `includePartialMessages: true`, Stop hook 하나.

**표의 열.**
- **녹화**: 녹화 10개에 나온 횟수와, 몇 개의 대화에 나왔는지.
- **fold**: `shared/fold.ts`가 지금 하는 일. "버림"은 읽지 않고 넘긴다는 뜻이다.

## 1. 대화 본문 — 오고, 화면에 쓰인다

| SDK 메시지 | 내용 | 녹화 | fold |
|---|---|---|---|
| `user` (content가 문자열) | 번역자가 보낸 말 | 12 (10/10) | `user` 항목 |
| `user` (content가 text 블록) | Claude Code가 스스로 넣은 글("[Request interrupted by user]" 등). `isSynthetic`인 것도 있다 | 3 (3/10) | 버림. 번역자의 말이 아니다 |
| `user` 안의 `tool_result` | 도구의 답 | 22 (9/10) | 같은 id의 `tool` 항목에 결과와 상태(done/error)를 붙임 |
| `assistant` 안의 `text` | Claude의 답(완성된 블록) | 14 (9/10) | `text` 항목 |
| `assistant` 안의 `thinking` | Claude의 생각(완성된 블록) | 17 (9/10) | `thinking` 항목 |
| `assistant` 안의 `tool_use` | 도구 호출: 이름, 입력 | 22 (9/10) | `tool` 항목(status: running) |
| `assistant` (model `<synthetic>`, `error` 있음) | Claude 대신 Claude Code가 한 말. 녹화에서는 로그인 안 됨(`authentication_failed`) | 1 (1/10) | 항목으로 넣지 않고 `error`에 코드를 둠 |
| `stream_event` `content_block_start` / `delta` / `stop` | 답과 생각이 글자 단위로 흘러옴. 도구 입력(`input_json_delta`), 서명(`signature_delta`)도 온다 | 수천 (9/10) | text·thinking만 `live`에 이어 붙임. 도구 입력과 서명은 버림 |
| `stream_event` `message_start` / `message_delta` / `message_stop` | API 응답 하나의 시작·끝 | 각 32 (9/10) | 버림 |
| `result` (`success`, `error_*`) | 턴 끝: 걸린 시간, 비용 누계, 토큰(`usage`, `modelUsage`), 끝난 이유 | 12 (10/10). `error_during_execution`은 멈춘 턴 1개 | `turn` 항목: 이유, 오류 여부, 시간, 이번 턴 비용. 토큰은 버림 |

## 2. 세션 상태 — 오고, 일부만 쓰인다

| SDK 메시지 | 내용 | 녹화 | fold |
|---|---|---|---|
| `system/init` | 세션 시작(턴마다 옴): 모델, 도구, MCP 서버, 권한 모드, Claude Code 버전 | 12 (10/10) | `sessionId`, `model`만 둠 |
| `system/session_state_changed` | `running` / `idle` / `requires_action` | 34 (10/10) | running·idle만 `status`에 둠 |
| `system/status` | `requesting`(API 요청 중) / `compacting`(압축 중), 압축 결과 | 33 (10/10) | 버림 |
| `system/thinking_tokens` | 생각 토큰 수 추정치, 누계와 증분 | 603 (9/10) | 버림 |
| `system/notification` | 알림 문구와 우선순위. 녹화에서는 "stop hook problem · ctrl+o to see"(우리 Stop hook이 실패했을 때) | 2 (2/10) | 버림 |
| `command_lifecycle` | 보낸 말이 queued → started → completed | 26 (10/10) | 버림. **`SDKMessage` 유니언에 없다.** 형식이 예고 없이 바뀔 수 있다 |

## 3. 이 앱에서도 올 수 있지만 녹화에 없던 것

드문 일이 있을 때만 온다. 보여주려면 먼저 실제 형식을 녹화해야 한다.

| SDK 메시지 | 언제 오나 | 주요 필드 |
|---|---|---|
| `system/api_retry` | API 요청이 실패해 다시 시도할 때 | 몇 번째, 최대 횟수, 대기 ms, HTTP 상태, 오류 코드 |
| `rate_limit_event` | 사용 한도 정보가 바뀔 때 | 상태(allowed / allowed_warning / rejected), 다시 풀리는 시각, 한도 종류(five_hour, seven_day…), 사용률 |
| `system/compact_boundary` | 대화가 길어 압축했을 때 | 자동·수동, 압축 전후 토큰 |
| `system/model_refusal_fallback` | 모델이 답을 거부해 다른 모델로 한 번 다시 시도할 때 | 거부한 모델, 대신 쓴 모델 |
| `system/model_refusal_no_fallback` | 모델이 답을 거부했고 다시 시도하지 않을 때 | 거부한 모델 |
| `system/informational` | 안내 문구(hook이 막은 이유 등) | 문구, 수준(info / notice / suggestion / warning) |
| `system/permission_denied` | 도구 호출이 자동으로 거부됐을 때 | 도구 이름, 이유 |
| `auth_status` | 로그인 진행 중일 때 | 진행 여부, 출력, 오류 |
| `system/session_writes_lost` | 디스크가 차서 대화 파일을 저장하지 못했을 때 | 잃은 것 |

## 4. 이 앱 설정에서는 오지 않는 것

Claude에게 fitz 도구만 주고 `~/.claude` 설정·플러그인·하위 에이전트를 쓰지 않으므로 생기지 않는다. 설정을 바꾸면 다시 본다.

| SDK 메시지 | 무엇 | 오지 않는 이유 |
|---|---|---|
| `system/task_started`, `task_updated`, `task_progress`, `task_notification`, `background_tasks_changed` | 하위 에이전트·백그라운드 작업 | Task 도구가 없다(`tools: []`) |
| `tool_progress` | 오래 걸리는 도구의 진행 | Claude Code 자체 도구(Bash 등)와 하위 에이전트용. fitz 도구는 바로 끝난다 |
| `tool_use_summary` | 도구 여러 번을 한 줄로 요약 | 녹화에 없음. 같은 이유로 보인다(추정) |
| `system/hook_started`, `hook_progress`, `hook_response` | 설정 파일에 적힌 hook의 실행 | 설정 파일을 읽지 않는다(`settingSources: []`). 우리 Stop hook은 코드 안의 콜백이라 이 메시지를 내지 않았다(녹화로 확인) |
| `system/plugin_install`, `commands_changed`, `local_command_output` | 플러그인, 슬래시 명령 | 플러그인·슬래시 명령을 쓰지 않는다 |
| `system/memory_recall` | 메모리 불러오기 | 메모리 설정을 읽지 않는다 |
| `prompt_suggestion` | 다음에 보낼 말 추천 | `promptSuggestions`를 켜지 않았다 |
| `system/elicitation_complete` | MCP 서버의 URL 확인 완료 | fitz 도구는 묻지 않는다 |
| `system/files_persisted` | 파일 저장 완료 | 파일을 다루지 않는다 |
| `conversation_reset` | /clear 등으로 새 대화 | 슬래시 명령을 쓰지 않는다. 새 대화는 앱이 직접 연다 |
| `user` (replay) | 이어 붙인 대화의 지난 말을 다시 보냄 | 녹화에 없음 |
| `system/control_request_progress`, `worker_shutting_down`, `mirror_error` | 원격 실행·대화 미러 | 쓰지 않는다 |

## 5. 화면 컴포넌트와의 대응 (shadcn AI Elements)

**AI Elements는 shadcn/ui로 옮겨 갔다.** 원래 사이트(elements.ai-sdk.dev)에는 "2026년 11월 말 지원 종료"라고 적혀 있다. 새 위치는 [ui.shadcn.com/docs/ai-elements](https://ui.shadcn.com/docs/ai-elements)다. 라이브러리 패키지가 아니라 shadcn 컴포넌트를 조합한 코드를 프로젝트에 복사해 넣는 방식이다(`pnpm dlx shadcn@latest add …`). 컴포넌트 자체는 Vercel `ai` 패키지에 의존하지 않는다. 다만 문서의 예시는 `ai`의 메시지 모양(`useChat`의 parts)을 기준으로 쓰였다. 그래서 fold의 항목을 컴포넌트의 props로 옮기는 코드는 우리가 쓴다. 이 앱의 shadcn 설정은 `app/components.json`에 있다(style `base-luma`, 아이콘 hugeicons).

shadcn 쪽 AI Elements 목록(21종): Chain of Thought, Chat, Checkpoint, Confirmation, Context, File Tree, Inline Citation, Message, Model Selector, Plan, Prompt Input, Queue, Reasoning, Sources, Stack Trace, Subagent, Suggestion, Task, Terminal, Test Results, Tool. 그 밖에 Shimmer는 CSS 유틸리티다(`/docs/utils/shimmer`).

**패턴이지 컴포넌트가 아니다(설치해서 확인, 2026-12-04).** shadcn의 AI Elements 페이지에 있는 Tool, Reasoning, Confirmation 등은 설치되는 파일이 아니다. 기본 부품을 조합하는 예시 코드다. 설치되는 부품은 다음과 같다(shadcn 4.23.1, `app/src/components/ui/`):

| 부품 | 파일 | 무엇 |
|---|---|---|
| Message | `message.tsx` | 한 사람의 말 한 덩어리: `Message`(`align` start/end), `MessageContent`, `MessageHeader`, `MessageFooter`, `MessageAvatar`, `MessageGroup` |
| Bubble | `bubble.tsx` | 말풍선: `Bubble`(`variant` default/secondary/muted/tinted/outline/ghost/destructive, `align`), `BubbleContent` |
| Trace | `trace.tsx` | 진행 기록 한 줄과 펼치는 상세: `TraceLine`(`status` running/error/pending; running이면 제목이 반짝임), `TraceIcon`, `TraceTitle`, `TraceDescription`, `TraceCollapsible`, `TraceCollapsibleTrigger`, `TraceCollapsibleContent` |
| CodeBlock | `code-block.tsx` | 코드·JSON 상자: `CodeBlock`, `CodeBlockHeader`, `CodeBlockTitle`, `CodeBlockCopyButton`, `CodeBlockContent`(`wrap`, `lineNumbers`). 색칠은 `src/lib/highlighter.tsx`(shiki, 쓰는 언어만 처음 쓸 때 불러옴) |
| Item | `item.tsx` | 이미 있던 부품. 승인 요청 상자에 쓴다 |

그래서 구조는 이렇다. `components/ui/`의 부품은 shadcn이 쓴 그대로 두고 고치지 않는다(다시 설치하면 덮인다). 조수 패널의 조각은 `components/agent/`에 우리가 조합해 만든다. fold의 항목을 받아 부품으로 그리는 일은 이 조각들이 한다.

| 화면에 그릴 것 (fold) | 조각 (`components/agent/`) | 쓰는 부품 | 옮기는 방법 |
|---|---|---|---|
| `user` | 사용자 말 | Message(`align="end"`) + Bubble | 문자열 그대로 |
| `text` | Claude의 답 | Message + Bubble(`ghost`) | 마크다운으로 그린다(아래) |
| `thinking` | 생각 | Trace: 한 줄("생각함")을 펼치면 본문 | 쓰는 중이면 `status="running"` |
| `tool` | 도구 호출 | Trace: 한 줄(도구 이름)을 펼치면 입력·결과를 CodeBlock(JSON)으로 | running → `running`, error → `error`, done → 없음 |
| `live` (쓰는 중인 글) | kind에 따라 생각 또는 답 | 위와 같음 | 문자열 그대로 |
| `status: running`, 글이 아직 없을 때 | 기다림 표시 | TraceLine(`running`)의 반짝임(`shimmer`, 이미 `index.css`에 있음) | — |
| `turn` | 턴 끝 | 지금의 `TurnVerdict` 유지 | — |
| 쓰기 승인(`Ask`, 서버가 보냄) | 승인 요청 | Item + Button | 승인·거절·항상 버튼을 지금의 응답에 연결 |
| (새로) 턴의 토큰 사용량 | 사용량 | HoverCard + Progress (미설치) | `used`, `limit`, `percent`. `limit`은 모델별로 우리가 정한다 |
| 입력창 | 입력창 | 지금의 Textarea 유지 | 파일 첨부는 쓰지 않는다(PDF·이미지는 Claude에게 보내지 않는다) |

**답의 마크다운 (2026-12-04).** react-markdown 10.1.0 + remark-gfm 4.0.1 + remark-breaks 4.0.0. 읽는 설정은 `components/agent/markdown-options.ts`(테스트 있음), 그리는 법은 `assistant-text.tsx`다. 고른 이유: 답이 짧아(녹화 16개 모두 몇 문단) 스트리밍 전용(Streamdown)의 이점이 없고, HTML을 아예 그리지 않는 편이 단순하고 안전하다(LogRocket 벤치마크 2026-10: 짧은·중간 답에서 차이 없음).

| 정한 것 | 이유 |
|---|---|
| `~` 하나는 취소선이 아니다(`singleTilde: false`) | 기본값이면 `¶3~5와 ¶8~9`의 가운데가 지워져 보인다(직접 그려서 확인). 한국어는 범위를 `~`로 쓴다 |
| 줄바꿈 하나도 줄바꿈(remark-breaks) | Claude는 굵은 소제목 다음 줄에 본문을 쓴다. 마크다운 규칙대로면 한 줄로 붙는다 |
| HTML은 글자로 | react-markdown 기본값. `rehype-raw`는 넣지 않는다 |
| 그림은 설명 글자만 | 페이지는 다른 곳에서 아무것도 받지 않는다(CSP `img-src 'self' data:`). 그리려 하면 미리 받기까지 시도한다 |
| 링크는 새 창으로 | `electron/main.ts`가 새 창의 https 링크를 사람의 브라우저로 연다. 같은 창 이동은 막혀 있다. `javascript:` 같은 주소는 react-markdown이 비운다 |
| 인용은 책의 한국어 글꼴 | Claude가 제안하는 번역을 인용으로 쓴다. `.reading`은 쓰지 않는다(`break-spaces`가 블록 사이 줄바꿈을 빈 줄로 보인다) |
| 각주 id는 답마다 다르게 | 한 화면에 답이 여럿이다 |

쓰는 중인 답에서 닫히지 않은 표시(`**굵`)는 닫힐 때까지 그대로 보인다.

한 턴의 도구 여러 개를 한 줄로 묶고 싶으면 Chain of Thought 패턴("3단계로 찾아봄", Trace의 중첩)을 쓸 수 있다. 처음에는 쓰지 않는다.

## 6. 정리

- 화면에 컴포넌트를 입힐 대상은 fold의 항목 다섯 종류(`user`, `text`, `thinking`, `tool`, `turn`)와 지금 쓰는 중인 글(`live`), 실행 상태(`status`)다.
- 새로 보여줄 만한 후보:
  - 바로 붙일 수 있는 것(이미 온다): 턴의 토큰 사용량(`result.usage`), 알림(`system/notification`), 생각 토큰 수(`system/thinking_tokens`).
  - 녹화부터 해야 하는 것: 재시도(`api_retry`), 사용 한도(`rate_limit_event`), 압축(`compact_boundary`).
- 하나를 더할 때마다 `shared/fold.ts`, `shared/live-protocol.ts`의 `ConversationState`, `server/agent/fold.test.ts`를 함께 고친다. `ConversationState`는 `z.strictObject`라 fold의 타입과 다르면 컴파일되지 않는다.
- `command_lifecycle`은 SDK가 정의하지 않은 메시지라 기대지 않는다.
