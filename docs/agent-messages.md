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

| SDK 메시지 | 내용 | 녹화 | fold | 지금 화면 (2026-12-04) |
|---|---|---|---|---|
| `user` (content가 문자열) | 번역자가 보낸 말 | 12 (10/10) | `user` 항목 | ✅ 오른쪽 말풍선, 그 아래 Undo changes |
| `user` (content가 text 블록) | Claude Code가 스스로 넣은 글("[Request interrupted by user]" 등). `isSynthetic`인 것도 있다 | 3 (3/10) | 버림. 번역자의 말이 아니다 | — 보이지 않아야 한다 |
| `user` 안의 `tool_result` | 도구의 답 | 22 (9/10) | 같은 id의 `tool` 항목에 결과와 상태(done/error)를 붙임 | ✅ 도구 줄을 펼치면 Output. 거절·답 없음은 조용히 |
| `assistant` 안의 `text` | Claude의 답(완성된 블록) | 14 (9/10) | `text` 항목 | ✅ 마크다운 |
| `assistant` 안의 `thinking` | Claude의 생각(완성된 블록) | 17 (9/10) | `thinking` 항목. `ms`: 앞서 오간 것(번역자의 말, 도구의 답, Claude의 블록)의 `timestamp`부터 이 메시지의 `timestamp`까지 | ✅ "Thought 2.9s" 줄, 펼치면 본문 |
| `assistant` 안의 `tool_use` | 도구 호출: 이름, 입력 | 22 (9/10) | `tool` 항목(status: running) | ✅ "Read ¶3" 같은 줄. 쓰기는 그 자리에 승인 상자 |
| `assistant` (model `<synthetic>`, `error` 있음) | Claude 대신 Claude Code가 한 말. 녹화에서는 로그인 안 됨(`authentication_failed`) | 1 (1/10) | 항목으로 넣지 않고 `error`에 코드를 둠 | ✅ 턴 끝의 오류 말풍선 |
| `stream_event` `content_block_start` / `delta` / `stop` | 답과 생각이 글자 단위로 흘러옴. 도구 입력(`input_json_delta`), 서명(`signature_delta`)도 온다 | 수천 (9/10) | text·thinking·도구 입력을 `live`에 이어 붙임. 서명은 버림 | ✅ 쓰는 중인 답·생각·도구 입력("Writing ¶5") |
| `stream_event` `message_start` / `message_delta` / `message_stop` | API 응답 하나의 시작·끝 | 각 32 (9/10) | 버림 | — |
| `result` (`success`, `error_*`) | 턴 끝: 걸린 시간, 비용 누계, 토큰(`usage`, `modelUsage`), 끝난 이유 | 12 (10/10). `error_during_execution`은 멈춘 턴 1개 | `turn` 항목: 이유, 오류 여부, 시간, 이번 턴 비용. 토큰은 버림 | ✅ 시간, Stopped, 오류, 검사 결과. ❌ 맥락 사용량 (§6의 2). 비용은 보이지 않기로 함 |

## 2. 세션 상태 — 오고, 일부만 쓰인다

| SDK 메시지 | 내용 | 녹화 | fold | 지금 화면 (2026-12-04) |
|---|---|---|---|---|
| `system/init` | 세션 시작(턴마다 옴): 모델, 도구, MCP 서버, 권한 모드, Claude Code 버전 | 12 (10/10) | `sessionId`, `model`만 둠 | ❌ 모델 이름은 fold에 있지만 보이지 않는다 (§6의 5) |
| `system/session_state_changed` | `running` / `idle` / `requires_action` | 34 (10/10) | running·idle만 `status`에 둠 | ✅ 일하는 중(Stop 단추, 기다림 줄). `requires_action`은 승인 상자와 같은 뜻이라 따로 쓰지 않는다 |
| `system/status` | `requesting`(API 요청 중) / `compacting`(압축 중), 압축 결과 | 33 (10/10) | 버림 | ❌ `compacting`만 보일 가치가 있다 (§6의 4) |
| `system/thinking_tokens` | 생각 토큰 수 추정치, 누계와 증분 | 603 (9/10) | 생각을 쓰는 중이면 `live.tokens`에 누계 | ✅ "Thinking ~279 tokens" (쓰는 중에만) |
| `system/notification` | 알림 문구와 우선순위. 녹화에서는 "stop hook problem · ctrl+o to see"(우리 Stop hook이 실패했을 때) | 2 (2/10) | 버림 | — 보이지 않는다. 문구가 터미널용("ctrl+o")이라 번역자에게 쓸모가 없다 |
| `command_lifecycle` | 보낸 말이 queued → started → completed | 26 (10/10) | 버림. **`SDKMessage` 유니언에 없다.** 형식이 예고 없이 바뀔 수 있다 | — 기대지 않는다 |

## 3. 이 앱에서도 올 수 있지만 녹화에 없던 것

드문 일이 있을 때만 온다. 보여주려면 먼저 실제 형식을 녹화해야 한다. 2026-12-04 기준 모두 화면에 없다(§6의 3·4·7).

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
| (새로) 맥락 사용량 | 사용량 | HoverCard + Progress (미설치) | `used`, `limit`, `percent`. `limit`은 `result.modelUsage[모델].contextWindow`가 준다(녹화: 1,000,000) |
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

## 6. 아직 화면에 없는 것과 할 일 (2026-12-04)

대화의 본문(§1)과 승인, 턴 끝, 마크다운은 모두 그려진다. 남은 것을 해 볼 만한 순서로 적는다.

| # | 보여줄 것 | SDK에서 오는 것 | 녹화 | 고칠 곳 | shadcn 쪽 | 가치 |
|---|---|---|---|---|---|---|
| 1 | ✅ **끝남(2026-12-04)**. **Claude가 도구 입력을 쓰는 중** ("Writing ¶5…"). fold의 `live`에 `kind: "tool"`(id, 이름, 온 만큼의 입력), `PROTOCOL_VERSION` 19. 덜 끝난 입력은 `partial-json.ts`가 읽는다: 숫자는 끝난 게 보일 때만(5가 57이 될 수 있다), 문자열은 온 만큼 | `stream_event` `content_block_start`(tool_use: 이름) + `input_json_delta` | 있음 (녹화는 100~160자라 짧다. 실제 단락은 더 길어 몇 초가 될 수 있다 — 추정, 재지 않음) | fold의 `live`에 도구 종류를 더함(이름, 쓰는 중인 입력) → `ConversationState`, `blocks.ts`, `tool-call.tsx` | Trace의 running 줄 (공식 예시의 `input-streaming`) | 높음: 지금 화면이 사실과 다르다 |
| 2 | ✅ **끝남(2026-12-05)**. 계획을 바꿨다: `result`를 접는 대신, Octave처럼 SDK에 묻는다. 입력창 옆 단추 → 사용량 카드(shadcn Popover + Progress): Context(`getContextUsage({ detail: "full" })`, 공식), Plan usage(`usage_EXPERIMENTAL_MAY_CHANGE_DO_NOT_RELY_ON_THIS_API_YET`, 실험 — `server/agent/usage.ts` 한 곳에서 타입에 있는 칸만 읽고, 모양이 다르면 그 칸만 숨김), Compact(`/compact`). 실제로 잰 것: 질문 전에도 답한다, 315 ms / 15–261 ms, 비용 없음. Claude Code가 떠 있을 때만 묻고(묻자고 띄우지 않는다), 사용량은 서버가 마지막 값을 기억한다. Context 패턴의 HoverCard 대신 Popover: 단추가 들어 있다. PROTOCOL_VERSION 22. 프로토콜 `usage` 요청·응답. 원래 적은 안: **맥락 사용량**: 대화가 창의 몇 %를 쓰는지 | `result.modelUsage[모델].contextWindow` + 마지막 API 호출의 입력 토큰(`usage.iterations`의 마지막) | 있음 | fold의 `turn`에 토큰을 더함. 다시 연 대화는 DB(`agent_turn`)에 토큰이 없어 다음 턴까지 안 보인다 — 열을 더하면 책 버전이 오른다 | Context 패턴 (HoverCard + Progress, 둘 다 미설치) | 중간: 긴 대화가 압축되기 전에 알 수 있다 |
| 3 | ✅ **끝남(2026-12-05)**. **사용 한도와 재시도**: fold의 `limit`(상태, 한도 종류, 풀리는 시각 — 초 단위, 사용률)과 `retry`(몇 번째 / 최대, 오류 코드), `PROTOCOL_VERSION` 21. 한도는 입력창 위 shadcn `Alert`(가까워짐: 기본, 도달: destructive), 재시도는 대화 끝 `Marker`. 문구는 `lib/limits.ts`(테스트). 실제로 받아 본 값(2026-12-05): 7일 한도, 사용률은 SDK 타입에 없는 `unifiedWindows`에만 있어 읽지 않는다 → 사용률 숫자는 사용량 팝업(SDK의 `/usage` 함수)에서. 한도에 닿아도 보내기는 막지 않는다 | `rate_limit_event`, `system/api_retry` | 없음 (일부러 일으키기 어렵다: SDK 타입대로 손으로 만든 녹화가 필요) | fold에 대화 상태로 더함(항목이 아니라 지금의 상태) | Bubble 또는 패널 아래 한 줄 | 높음: 지금은 한도에 걸리면 턴이 오류로 끝난 뒤에야 안다. 재설정 시각은 아직 어디에도 없다 |
| 4 | ✅ **끝남(2026-12-05)**. **대화 압축**: 녹화 `compact`(질문 → /compact → 질문). fold의 `compact` 항목(자동·수동, 전후 토큰, 시간, 요약, 실패 이유)과 `compacting`, `PROTOCOL_VERSION` 20. 압축 뒤의 요약(`isSynthetic`, 파일에서는 `isCompactSummary`)과 명령 기록(`<command-name>`, `<local-command-stdout>`)은 번역자의 말이 아니다 — 고치기 전에는 말풍선으로 보였다. 화면은 Marker separator, 펼치면 요약. **한계**: SDK는 파일을 압축 지점부터만 돌려주어, 다시 연 대화에는 압축 이전이 없다(요약만). shadcn `spinner`는 이 hugeicons와 컴파일되지 않아 아이콘을 직접 쓴다 | `system/compact_boundary`, `system/status` `compacting` | `status`는 있음(`compacting`은 없음), 경계는 없음 | fold에 `compact` 항목 | 가로줄 + 작은 글씨 | 중간: 긴 작업에서 Claude가 앞 내용을 잊은 듯 보일 때의 이유 |
| 5 | ✅ **끝남(2026-12-06)**. **모델과 effort**: 입력창 안 한 버튼(모델은 진하게, effort는 흐리게), Popover + ToggleGroup, ⌃⌘1…로 모델, ⇧⌘/로 effort. 목록은 `supportedModels()`를 대화와 같은 제한을 건 Claude Code에 물어 얻는다(질문 없이 띄웠다 닫음, 비용 없음) | `supportedModels()`, `setModel`, `applyFlagSettings({ effortLevel })` | — | `models.ts`, `session.ts`(`askModels`), `host.ts` | Popover, ToggleGroup, Kbd | — |
| 8 | ✅ **끝남(2026-12-06)**. **패널 머리: 대화 이름과 진행 상태**. shadcn `Item` 한 줄: 앞에 상태 표시(작업 중 스피너, 승인 대기 주황 점, 쉬는 중 흐린 점), 이름(첫 질문의 첫 줄, 길면 말줄임), 뒤에 목록·새 대화 단추. 이름은 snapshot의 `title`과 `titled` 이벤트(snapshot은 Claude Code가 시작하기 전에 보내면 "작업 중 아님"이라 말해 버린다) | `session_state_changed`(fold의 `status`), 승인 대기 | 있음 | `conversation-header.tsx`, `host.ts` | Item | — |
| 6 | ✅ **끝남(2026-12-06)**. **생각한 시간과 토큰**: 쓰는 중에는 "Thinking ~279 tokens"(`thinking_tokens`의 누계, SDK 말대로 진행 표시용 추정치 — 파일에 남지 않고, `usage.output_tokens`는 생각과 답을 합친 수라 생각만 뺄 수 없다), 끝나면 "Thought 2.9s". 시간은 서버가 재지 않고 메시지의 `timestamp`로 센다: 실시간과 파일이 밀리초까지 같아(녹화 10개 모두 확인) 다시 연 대화도 같은 시간을 보인다. 첫 토큰까지 기다린 시간이 들어간다 — 번역자가 기다린 시간이다. Claude Code가 덧붙인 것(압축 요약, 슬래시 명령 기록, 턴이 끝날 때 앱이 돌려보내는 말 — 실시간은 synthetic 메시지, 파일은 2 ms 뒤의 system 줄)은 세지 않는다. 압축 뒤 다시 연 대화에서 압축 전부터 남은 생각은 앞이 없어 시간이 없다. fold의 `said`, `thinking.ms`, `live.tokens`, `PROTOCOL_VERSION` 24 | `system/thinking_tokens`, `assistant`·`user`의 `timestamp` | 있음 (603) | fold | TraceDescription | 낮음 |
| 7 | ✅ **끝남(2026-12-06)**. **모델의 답 거부, 안내 문구, 대화 파일 저장 실패**. 거부 후 다른 모델이 답함: `refusal` 항목, Claude의 메시지 안 `Marker` "Opus 5.5 declined this · Sonnet 5.5 answered". SDK가 말한 대로 `retracted_message_uuids`의 블록은 지운다 — 그래서 Claude의 블록(text, thinking, tool)에 메시지 `uuid`를 둔다(실시간과 파일이 같다). `scope: "session"`이면 Claude Code가 그 세션을 그 모델로 돌리므로 대화의 선택도 그 모델로 바꿔 저장하고 알린다(host). `local`(서브에이전트)은 대화의 일이 아니다. 거부하고 끝남: `destructive` Bubble, 턴 오류와 같다. 안내 문구: `notice` 항목, `Marker`(notice는 흐리게, suggestion·warning은 진하게, info는 SDK 말대로 보이지 않음, 같은 `tool_use_id`는 자리에서 바뀜). 저장 실패: 대화의 `lost`, 입력창 위 `destructive` Alert(대화 기록을 잃었을 때만). 이 메시지는 Claude Code가 끝날 때만 와서, 세션을 끝낼 때 입력을 닫고 스스로 끝나기를 기다린다(쉬는 중이면 35 ms, 2초가 지나면 return()). **한계**: 하나도 실제로 받아 본 적 없다 — 녹화 대신 SDK 타입대로 만든 줄(`declined.made.jsonl`). 파일에 남는지 모른다. 저장 실패는 서버의 기억에만 있다. `PROTOCOL_VERSION` 25 | `system/model_refusal_*`, `informational`, `session_writes_lost` | 없음 (손으로 만든 줄) | fold, host, session | Marker, Bubble, Alert | 낮음: 드물다 |

보이지 않기로 한 것: **Claude Code가 지어 주는 대화 이름(`ai-title`)** — 2026-12-03 `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1`(`959ac58`)을 넣은 뒤로 대화 파일에 생기지 않는다(그 전 3개는 모두 있고 뒤 4개는 모두 없다. 플래그만 켜고 끈 실측은 못 했다). 이 이름 하나를 위해 사용 통계·오류 보고 같은 부가 통신을 다시 켜지 않기로 했다(2026-12-06). 있으면 `getSessionInfo(id, { dir })`의 `customTitle`로 읽힌다(SDK 문서에는 /rename 이름이라고만 적혀 있다). 더 나은 이름이 필요해지면 앱이 첫 턴 뒤 짧은 요청으로 직접 짓는다(같은 Anthropic으로만 간다, 대화마다 약간의 비용). 턴 비용(구독제라 추정치가 혼란을 준다), `notification`(문구가 터미널용), `requires_action`(승인 상자와 같은 뜻), `command_lifecycle`(SDK 밖), 하위 에이전트·hook·플러그인(§4, 이 앱에서 오지 않는다).

하나를 더할 때마다 `shared/fold.ts`, `shared/live-protocol.ts`의 `ConversationState`(`z.strictObject`라 fold의 타입과 다르면 컴파일되지 않는다), `server/agent/fold.test.ts`, `app/src/components/agent/blocks.ts`와 그 테스트를 함께 고친다. 프로토콜이 바뀌면 `PROTOCOL_VERSION`을 올린다.

## 7. 남은 것마다 쓸 shadcn 부품 (2026-12-04, 공식 문서와 예시 코드를 읽고)

읽은 것: ui.shadcn.com의 AI Elements 패턴 6개(Context, Tool, Reasoning, Model Selector, Chat, Checkpoint)와 부품 예시 코드(`marker`, `message-scroller`, `spinner`, `progress`, `hover-card`). 여섯 패턴 어디에도 사용 한도, 재시도, 대화 압축은 없다. 그 셋은 `Marker` 예시에서 가져온다.

**새로 설치할 부품.** 지금 있는 것: `trace`, `bubble`, `message`, `code-block`, `item`, `input-group`, `table`, `checkbox`, `tooltip`.

| 부품 | 무엇 | 쓰는 곳 |
|---|---|---|
| `marker` (+ `spinner`) | 대화 안의 한 줄 표시. `variant="separator"`는 양옆에 선이 있는 가운데 글. 스피너·`shimmer`와 함께 `role="status"`로 쓴다 | 3, 4, 7 |
| `hover-card` + `progress` | 올리면 뜨는 작은 카드와 막대 | 2 |
| `message-scroller` | 채팅 스크롤: 맨 아래에 있을 때만 따라 내려가고, 위로 올리면 "아래로" 단추. **새 의존성 `@shadcn/react`** | 8 |
| `dropdown-menu` | Model Selector의 메뉴 | 5 (모델 바꾸기가 생길 때) |

| # | 보여줄 것 | 정석 패턴 | 부품 조합 (공식 코드 기준) | 우리가 다르게 해야 할 것 |
|---|---|---|---|---|
| 1 | 도구 입력을 쓰는 중 | **Tool**의 `input-streaming` 상태 | `TraceLine status="running"` + 제목 "Running {command}". 입력의 나머지는 쓰는 중에 보이지 않는다 | 제목을 지금의 `describe()`로 ("Writing ¶5"). 쓰는 중인 입력은 덜 끝난 JSON이라, 이름(`id`)이 읽히기 전에는 "Writing a paragraph". 부품은 이미 있다 |
| 2 | 맥락 사용량 | **Context** | `HoverCard` 트리거 = `Button outline sm` "{percent}% context", 카드 = "Context  {used} / {limit}" + `Progress` | 공식 예시는 `limit`을 앱이 정한다(AI SDK가 안 줌). Agent SDK는 준다: `modelUsage[모델].contextWindow`. `used`도 예시처럼 턴 전체 입력+출력을 더하면 도구를 여러 번 부른 턴에서 부풀려진다 → 마지막 API 호출의 입력 토큰(`usage.iterations`의 마지막: input + cache read + cache creation) |
| 3 | 사용 한도·재시도 | 공식 패턴 없음 → **Marker** | 재시도: `Marker role="status"` + `Spinner` + `MarkerContent className="shimmer"` "Retrying · 2 of 10". 한도 경고: `Marker` + 아이콘 "80% of the 5-hour limit · resets 3:00". 거절(rejected): `Bubble variant="destructive"` (지금의 턴 오류와 같은 자리) | 재시도는 일시적이라 대화에 남기지 않는다(지금 상태로만). 한도는 패널 아래, 입력창 위 한 줄 |
| 4 | 대화 압축 | 공식 패턴 없음 → **Marker** separator. 예시 코드에 그대로 있다 | 압축 중: `Marker variant="separator" role="status"` + `Spinner` + "Compacting conversation". 끝: 같은 separator + 체크 아이콘 + "Conversation compacted" | 끝난 것은 대화 항목으로 남긴다(파일에도 남는다 — 확인 필요) |
| 5 | 모델 이름 | **Model Selector**는 모델·노력 두 메뉴 (읽기 전용 모양은 없다) | 지금은 보여주기만: 입력창 아래 작은 글씨. 바꾸기가 생기면 공식 그대로 `InputGroup` 안 `DropdownMenu` 두 개 — `docs/assistant.md` §11의 "모델과 노력 수준 바꾸기"와 정확히 같은 모양 | — |
| 6 | 생각 토큰 수 | **Reasoning**은 토큰이 아니라 **시간**: "Thought" + `TraceDescription` "{seconds}s". 시간은 서버가 재서 보내라고 한다 | `TraceDescription` 하나 | 토큰(`thinking_tokens`)은 쓰는 중에만 온다. 정석을 따르면 시간: 생각 블록의 시작·끝(`content_block_start`/`stop`)을 서버가 재야 한다. 둘 다 파일에 남지 않아 다시 연 대화에는 없다 |
| 7 | 답 거부, 안내, 저장 실패 | 공식 패턴 없음 | 거부·저장 실패: `Bubble variant="destructive"`. 안내: `Marker` | — |
| 8 | ✅ **끝남(2026-12-06)**. 스크롤 | **Chat**은 `MessageScroller`를 쓴다 (`autoScroll`, 사람 말에 `scrollAnchor`, `MessageScrollerButton`) | 위 Chat 구성 그대로: `components/agent/conversation-log.tsx`(Provider `autoScroll` → Root → Viewport → Content, 밖에 Button), `ConversationView`의 블록 하나가 `MessageScrollerItem` 하나, 사람 말이 `scrollAnchor`. 열면 끝에서, 끝에 있을 때만 따라 내려가고, 위로 올리면 "Scroll to end" 단추. 손으로 짠 `scrollIntoView`는 지웠다. 새 의존성 `@shadcn/react` 0.3.1(의존성 없음, 56 KB), `shadcn add`가 쓴 그대로 | — |

덤으로: **Checkpoint**(턴 뒤 separator에 Restore 단추)는 우리 "Undo changes"와 같은 일을 다른 자리에서 한다. 우리는 shadcn Message 예시대로 사람 말의 꼬리에 두었다. 바꿀 이유는 없다.
