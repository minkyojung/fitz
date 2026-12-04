# 구조 점검 — As-Is와 To-Be (2026-12-03)

지금 앱의 구조를 업계에서 흔히 쓰는 방식과 대조했다. 이 문서에는 무엇이 정석이고 무엇을 고칠지, 그리고 그 근거를 적는다. 작업 순서는 이 세 가지를 먼저 하고 설치·배포는 그다음이다. 구현하면서 달라지면 이 문서를 같은 커밋에서 고친다.

## 1. 결론

뼈대는 정석이고 그대로 둔다. 고칠 곳은 세 군데다.

| 영역 | 판정 | 근거 |
|---|---|---|
| Electron 셸 + 로컬 서버(127.0.0.1, 토큰·Host·Origin 검사) | 유지 | 로컬 서버와 웹 화면을 쓰는 앱은 흔하다(Jupyter, Docker Desktop, Octave). 화면을 브라우저로 테스트할 수 있다 |
| 화면과 서버가 같은 zod 스키마로 검사(`shared/protocol.ts`) | 유지 | tRPC 같은 공유 스키마 RPC와 같은 방식이다 |
| 명령 + op log + 역연산 + version(`server/commands.ts`) | 유지 | command 패턴과 연산 로그를 쓴다. "Claude가 한 것만 되돌리기"가 여기서 나온다. 1인 앱에 CRDT는 과하다 |
| 동기 SQLite, 읽기/쓰기 연결 분리, WAL | 유지 | 로컬 앱의 표준이다(better-sqlite3 문서) |
| Claude: 기본 도구 0개, fitz 도구만, 턴이 끝나면 앱이 검사, 놀고 있는 세션은 종료 | 유지 | 최소 권한에 결정적 검증을 더한 방식이다 |
| ① 화면의 변경 반영 | **고친다** | §2 |
| ② AI 출구 | **고쳤다** (배포 전 필수, `docs/assistant.md` §12) | §3 |
| ③ 서버 이벤트 루프 | **쟀다: 고칠 것 없음**, 로그로 지켜본다 | §4 |

## 2. 화면의 변경 반영

**As-Is.** 무엇이든 하나 바뀌면 `app/src/App.tsx`가 `getBook`, `listChapters`, `listPages`, `listGlossary`, `getSettings`를 모두 다시 요청하고, `chapter-view.tsx`가 장 전체의 `listSegments`와 `listNotes`를 다시 요청한다. 저장 한 번에 이 일이 두 번 일어난다. 저장한 쪽이 `onChanged()`를 직접 부르고(`use-segment-edits.ts`), 서버도 `changed`를 방송하기 때문이다(`server/live.ts`). Claude가 한 턴에 문단 30개를 쓰면 30번 일어난다. 방송에는 `name`과 `segmentIds`가 들어 있는데(`shared/live-protocol.ts`의 `BookChange`) 화면이 쓰지 않는다.

**To-Be.** 2026-12-03에 코드를 다시 읽고 고친 판이다. 기준은 `e2e/refresh.spec.ts`로, 저장 한 번에 화면이 다시 읽는 요청을 센다.
1. **겹친 신호를 묶는다(완료).** `App.tsx`의 `bookChanged`는 첫 신호부터 50ms 동안 온 신호를 하나로 묶는다. 저장한 쪽이 직접 부르는 `onChanged()`를 하나씩 지우지 않은 이유가 있다. 그 호출은 열두 곳쯤에 흩어져 있고, 서버가 알리지 않는 쓰기(`saveDraft`, `dropDraft`, `seenSourceChange`)와 실패(409) 때는 꼭 필요하다. 한 곳에서 묶으면 이중 요청과 몰린 방송(`undoAgent`는 변경마다 따로 알린다)이 함께 풀린다. 저장 한 번에 다시 읽는 요청이 11개에서 8개로 줄었다.
2. **고정 정보와 내용을 나눈다(완료).** 어떤 명령도 책 정보, 쪽 목록, 설정을 바꾸지 않는다(`COMMANDS`는 문단, 구조, 용어집, 노트뿐이다). 그래서 명령 이름별 범위 표는 필요 없다. 고정 정보(hello, 책, 쪽, 설정)는 처음 한 번, 그리고 다시 연결되거나 `bootId`가 바뀌었을 때만 받는다. 내용(장 목록, 용어집, 장의 문단과 노트)은 바뀔 때마다 받는다. 장 목록의 수와 용어집의 `mentions`는 문단이 바뀌면 함께 바뀌기 때문이다. TanStack Query의 기본 규칙과 같다. 변하지 않는 것은 `staleTime: Infinity`, 다시 연결되면 `refetchOnReconnect`([Important Defaults](https://tanstack.com/query/latest/docs/framework/react/guides/important-defaults)). 저장 한 번에 다시 읽는 요청이 8개에서 4개로 줄었다.
3. 필요할 때만: 측정에서 체감이 있으면 `listSegments`를 `ids`로도 받게 하고, 바뀐 문단만 교체한다. 지금은 `chapterId`로만 받는다.
4. 불변 조건이 둘 있다. 다시 받아 온 데이터가 편집 중인 행의 입력을 덮어쓰지 않는다. 다시 연결되거나 `bootId`가 바뀌면 전체를 다시 받는다.

Claude가 몇 초 간격으로 쓰는 문단을 그때마다 다시 받는 것은 비효율이 아니다. 실시간 반영이다. 비효율은 같은 순간에 겹치는 신호였다.

TanStack Query는 들이지 않는다. 쿼리가 7종이고 `useLoad`가 있다. 핵심은 라이브러리가 아니라 범위를 정하는 것이다.

React는 같은 task 안의 상태 변경만 자동으로 묶는다(React 18 automatic batching). WebSocket 메시지와 HTTP 응답은 서로 다른 task라서, 둘을 묶으려면 시간 창이 필요하다.

**근거.**
- [TkDodo, Using WebSockets with React Query](https://tkdodo.eu/blog/using-web-sockets-with-react-query): WebSocket 이벤트로 키 단위 무효화를 하는 것이 기본이다. 부분 갱신은 캐시에 직접 쓴다.
- [Real-time React: when the server has something to say](https://dev.to/maximusft/real-time-react-when-the-server-has-something-to-say-44f7): 무효화로 시작하고, 빈도가 요구할 때 직접 쓰기로 옮긴다.
- [Replicache, How it works](https://doc.replicache.dev/concepts/how-it-works): 서버는 내용 없는 신호(poke)를 보내고, 클라이언트는 다시 받는다. 클라이언트가 복제본을 들고 rebase까지 하는 sync engine은 1인용 로컬 앱에는 과하다.

## 3. AI 출구

**As-Is.** 1차 방어는 이미 구조로 되어 있다. `server/agent/session.ts`가 `tools: []`(Read·Bash 없음)와 `settingSources: []`로 설정하고, 모든 도구 결과는 `server/agent/tools.ts`의 `result()` 한 함수를 거쳐 텍스트 JSON으로 나간다. 없는 것은 세 가지다. 도구마다 나가도 되는 필드가 정해져 있지 않고, 무엇이 나갔는지 기록하지 않고, 프롬프트 쪽 경로를 기록하지 않는다.

**To-Be (완료, 2026-12-03).** 구현은 `docs/assistant.md` §12에 적었다. 계획과 달라진 점은 세 가지다.
1. 출력 스키마(`OUTPUTS`)로 도구마다 허용 목록을 둔다. 계획대로다.
2. 메시지 기록은 `UserPromptSubmit` hook이 아니라 `host.send()`에서 한다. 번역가의 말은 그 한 곳으로만 들어가고, 그곳은 우리 코드다.
3. 계획에 없던 구멍을 하나 막았다. 뜻하지 않은 실패의 메시지(경로가 들어 있을 수 있다)가 그대로 Claude에게 가던 것이다. 이제는 늘 같은 문구만 가고, 내용은 로그로만 간다.

`tools: []`와 `settingSources: []`는 이미 테스트로 고정되어 있었다(`session.test.ts`). 거기에 커넥터·메모리·스킬 설정과 `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`를 더했다. 내용 필터는 넣지 않았다.

**근거.**
- OWASP Top 10 for LLM 2025, LLM02 Sensitive Information Disclosure([Barracuda 해설](https://blog.barracuda.com/2024/11/20/owasp-top-10-risks-large-language-models-2025-updates), [Check Point 해설](https://www.checkpoint.com/cyber-hub/what-is-llm-security/sensitive-information-disclosure)): 입력과 출력을 모두 거르고, 민감한 데이터는 모델에 닿기 전에 막는다. 원천에서 막는 것이 먼저다. OWASP 원문은 직접 확인하지 않았고, 위는 2차 자료다.
- [Claude Agent SDK, Hooks](https://code.claude.com/docs/en/agent-sdk/hooks): 공식 가로채기 지점은 `PreToolUse`, `PostToolUse`, `UserPromptSubmit`이다.

## 4. 서버 이벤트 루프

**As-Is.** 서버의 Node 스레드 하나가 HTTP, WebSocket, Claude 스트림, 턴 검사, 동기 SQLite를 모두 처리한다. 긴 작업이 돌면 그동안 다른 일이 모두 멈춘다. 의심 가는 작업은 `server/backup.ts`의 `PRAGMA integrity_check`, 책 전체 검색, resync다. 실제로 재 보지는 않았다.

**To-Be.**
1. 잰다(완료). `server/loop-delay.ts`가 `perf_hooks.monitorEventLoopDelay`로 중앙값, p99, 최대를 10분마다 남기고, 서버가 멈출 때도 남긴다. Node가 기록하는 값에는 재는 간격(10ms)이 들어 있어서 그만큼 빼고 적는다.
2. 느린 것이 나오면 먼저 쿼리와 인덱스를 본다(`EXPLAIN QUERY PLAN`).
3. 본래 긴 일은 언제 돌릴지를 조정한다. 예를 들어 `integrity_check`를 `quick_check`로 바꾸거나 시작할 때 한 번만 돌린다.
4. 그래도 남는 것만 worker 하나에 읽기 전용 연결로 옮긴다.

**측정 결과(2026-12-04, 개발 사본).** 문단 1,149개, 장 30개, 용어 50개, 쪽 286개, 주석 167개이고, 가장 큰 장은 291문단이다. 일곱 번 잰 중앙값은 다음과 같다.

| 작업 | ms |
|---|---|
| 용어집 목록과 각 용어의 본문 등장 수(`glossaryInBook`) | 15.5 (최대 19.6) |
| 백업 사본 검사(`integrity_check`와 표별 행 수) | 4.5 (최대 14.0) |
| 가장 큰 장의 문단(`listSegments`) | 1.9 |
| Claude의 `read`, `search` | 1.1–1.5 |
| 번역 하나 저장(`updateSegment`) | 0.8 |
| 장 목록, 쪽 목록 | 1 미만 |
| 일일 사본 전체 | 29.5. 이 가운데 스레드를 붙잡은 것은 가장 길어도 0.6 |

서버를 띄워 둔 동안에도(시작할 때의 일일 사본 포함) 가장 긴 대기는 9ms였다. 모두 50ms보다 훨씬 짧아서 2–4는 하지 않는다. 지켜볼 것은 용어집 하나다. 용어 수 × 문단 수에 비례하므로, 용어가 300개가 되면 대략 90ms가 된다. 그때 로그의 최대값이 오르면 다시 본다.

**근거.**
- [Node.js, Don't Block the Event Loop](https://nodejs.org/en/learn/asynchronous-work/dont-block-the-event-loop): 이벤트 루프를 공정하게 쓰게 하는 것은 개발자의 책임이다. 긴 작업은 나누거나 옮긴다.
- [Node.js, perf_hooks.monitorEventLoopDelay](https://nodejs.org/api/perf_hooks.html#perf_hooksmonitoreventloopdelayoptions): 루프 지연을 재는 표준 도구다.
- [better-sqlite3, threads.md](https://github.com/WiseLibs/better-sqlite3/blob/master/docs/threads.md): 대부분은 메인 스레드에서 충분히 빠르다. worker는 아주 느린 쿼리에만 쓴다. 느린 원인은 대개 쿼리, 인덱스, WAL이다. node:sqlite도 같은 동기 모델이라 같은 결론이 적용된다고 보았다(추론).

## 5. 순서

1. §2의 1–3: 범위를 정하고, 이중 요청을 없애고, 몰린 방송을 묶는다.
2. §3: 출력 허용 목록, 기록, 설정 회귀 테스트.
3. §4의 1: 이벤트 루프를 잰다. 그다음은 측정 결과가 요구할 때만 한다.
4. 그다음 설치·배포.

## 6. 한계

- 성능 판단은 코드를 읽고 추정한 것이다. 실측은 §4의 1에서 한다.
- OWASP 원문과 Agent SDK hooks 문서는 검색 요약으로 확인했다. §3을 구현할 때 원문을 다시 읽는다.
