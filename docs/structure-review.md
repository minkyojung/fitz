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
| ② AI 출구 | **고친다** (배포 전 필수, `docs/architecture.md`의 §36) | §3 |
| ③ 서버 이벤트 루프 | **재 보고 결정한다** | §4 |

## 2. 화면의 변경 반영

**As-Is.** 무엇이든 하나 바뀌면 `app/src/App.tsx`가 `getBook`, `listChapters`, `listPages`, `listGlossary`, `getSettings`를 모두 다시 요청하고, `chapter-view.tsx`가 장 전체의 `listSegments`와 `listNotes`를 다시 요청한다. 저장 한 번에 이 일이 두 번 일어난다. 저장한 쪽이 `onChanged()`를 직접 부르고(`use-segment-edits.ts`), 서버도 `changed`를 방송하기 때문이다(`server/live.ts`). Claude가 한 턴에 문단 30개를 쓰면 30번 일어난다. 방송에는 `name`과 `segmentIds`가 들어 있는데(`shared/live-protocol.ts`의 `BookChange`) 화면이 쓰지 않는다.

**To-Be.**
1. 명령 이름(`change.name`)으로 다시 받을 범위를 정한다. 문단 편집이면 그 장, 용어집이면 용어집, split/merge면 그 장이다. 책 메타는 그것을 바꾸는 명령일 때만 다시 받는다.
2. 저장한 쪽이 직접 부르는 `onChanged()`를 없애고 서버 방송 하나만 따른다. 이것으로 이중 요청이 사라진다.
3. 짧은 시간에 몰린 방송은 한 번에 반영한다.
4. 필요할 때만: Claude가 연속으로 쓸 때 체감이 있으면 `listSegments`를 `ids`로도 받게 하고, 바뀐 문단만 교체한다. 지금은 `chapterId`로만 받는다.
5. 불변 조건이 둘 있다. 다시 받아 온 데이터가 편집 중인 행의 입력을 덮어쓰지 않는다. 다시 연결되거나 `bootId`가 바뀌면 전체를 다시 받는다(지금 동작).

TanStack Query는 들이지 않는다. 쿼리가 7종이고 `useLoad`가 있다. 핵심은 라이브러리가 아니라 범위를 정하는 것이다.

**근거.**
- [TkDodo, Using WebSockets with React Query](https://tkdodo.eu/blog/using-web-sockets-with-react-query): WebSocket 이벤트로 키 단위 무효화를 하는 것이 기본이다. 부분 갱신은 캐시에 직접 쓴다.
- [Real-time React: when the server has something to say](https://dev.to/maximusft/real-time-react-when-the-server-has-something-to-say-44f7): 무효화로 시작하고, 빈도가 요구할 때 직접 쓰기로 옮긴다.
- [Replicache, How it works](https://doc.replicache.dev/concepts/how-it-works): 서버는 내용 없는 신호(poke)를 보내고, 클라이언트는 다시 받는다. 클라이언트가 복제본을 들고 rebase까지 하는 sync engine은 1인용 로컬 앱에는 과하다.

## 3. AI 출구

**As-Is.** 1차 방어는 이미 구조로 되어 있다. `server/agent/session.ts`가 `tools: []`(Read·Bash 없음)와 `settingSources: []`로 설정하고, 모든 도구 결과는 `server/agent/tools.ts`의 `result()` 한 함수를 거쳐 텍스트 JSON으로 나간다. 없는 것은 세 가지다. 도구마다 나가도 되는 필드가 정해져 있지 않고, 무엇이 나갔는지 기록하지 않고, 프롬프트 쪽 경로를 기록하지 않는다.

**To-Be.**
1. `result()`에 들어가는 값을 도구마다 출력 스키마(zod)로 검사한다. 허용 목록에 있는 필드만 나간다.
2. 기록한다. `result()`에서 도구 이름, 크기, 해시를 남기고, `UserPromptSubmit` hook에서 프롬프트의 크기와 해시를 남긴다.
3. `tools: []`와 `settingSources: []`를 테스트로 고정한다. 이 설정이 깨지면 계약이 깨진다.
4. 이미지나 경로 패턴을 찾아내는 내용 필터는 보조로만 둔다. 넣는다면 마지막에 넣는다.
5. 로컬 모델은 붙일 때 같은 `result()`와 같은 기록을 쓰게 한다. 미리 추상화하지 않는다.

**근거.**
- OWASP Top 10 for LLM 2025, LLM02 Sensitive Information Disclosure([Barracuda 해설](https://blog.barracuda.com/2024/11/20/owasp-top-10-risks-large-language-models-2025-updates), [Check Point 해설](https://www.checkpoint.com/cyber-hub/what-is-llm-security/sensitive-information-disclosure)): 입력과 출력을 모두 거르고, 민감한 데이터는 모델에 닿기 전에 막는다. 원천에서 막는 것이 먼저다. OWASP 원문은 직접 확인하지 않았고, 위는 2차 자료다.
- [Claude Agent SDK, Hooks](https://code.claude.com/docs/en/agent-sdk/hooks): 공식 가로채기 지점은 `PreToolUse`, `PostToolUse`, `UserPromptSubmit`이다.

## 4. 서버 이벤트 루프

**As-Is.** 서버의 Node 스레드 하나가 HTTP, WebSocket, Claude 스트림, 턴 검사, 동기 SQLite를 모두 처리한다. 긴 작업이 돌면 그동안 다른 일이 모두 멈춘다. 의심 가는 작업은 `server/backup.ts`의 `PRAGMA integrity_check`, 책 전체 검색, resync다. 실제로 재 보지는 않았다.

**To-Be.**
1. 잰다. `perf_hooks.monitorEventLoopDelay`의 p99와 max를 로그에 남긴다. 요청 시간이 아니라 루프가 얼마나 막혔는지를 직접 잰다.
2. 느린 것이 나오면 먼저 쿼리와 인덱스를 본다(`EXPLAIN QUERY PLAN`).
3. 본래 긴 일은 언제 돌릴지를 조정한다. 예를 들어 `integrity_check`를 `quick_check`로 바꾸거나 시작할 때 한 번만 돌린다.
4. 그래도 남는 것만 worker 하나에 읽기 전용 연결로 옮긴다.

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
