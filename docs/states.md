# 일의 상태 — 새 표들이 함께 지키는 규칙 (2026-12-25 설계, 구현 전)

2026-12-24 설계의 새 표 넷(`issue`: Triage에서 그대로 둔 것, `wiki_inbox`: 위키 바구니, `proposal`: 제안, `work_item`: 작업 묶음)은 모양이 서로 달라 한 표로 합치지 않는다. 대신 이 문서의 규칙을 함께 지킨다. 그래서 Triage, 위키 바구니, Cycle이 같은 목록 부품과 같은 키, 같은 거르기를 쓰고, 기록을 꺼낼 때(`docs/training-data.md`) 한 가지 말로 읽힌다. 만들 때 이 문서를 같은 커밋에서 고친다.

Linear에서 온 생각이다. Linear는 팀마다 상태 이름이 달라도 모든 상태가 몇 가지 큰 종류(triage, backlog, 진행 중, 완료, 취소)에 속하고, 화면과 검색은 그 종류를 본다.

## 1. 상태는 셋, 이유는 따로

| 열 | 값 | 뜻 |
|---|---|---|
| `state` | `open` | 아직 번역가의 판단이나 일을 기다린다 |
| | `done` | 끝났다: 받았다, 마쳤다 |
| | `canceled` | 하지 않기로 했다: 거절했다, 버렸다, 그대로 두었다, 계획에서 뺐다 |
| `resolution` | 표마다 정한 낱말 | 왜 그 상태가 되었나. `open`이면 NULL |
| `closed_at` | UTC 시각 | `done`이나 `canceled`가 된 때. `open`이면 NULL |

| 표 | `done`의 이유 | `canceled`의 이유 |
|---|---|---|
| `issue` (Triage) | — | `kept` (그대로 둠) |
| `wiki_inbox` | `taken` (새 사실로), `merged` (있는 사실·항목에 합침) | `dropped` (버림), `duplicate` (이미 있는 것과 같음) |
| `proposal` | `accepted` (그대로), `edited` (고쳐서) | `rejected` (거절) |
| `work_item` | `finished` (장별 안내를 마침) | `dropped` (계획에서 뺌) |

- **읽을 때 정해지는 것은 저장하지 않는다.** 초벌·다듬기 묶음이 끝났는지는 문단 상태로 정해지고(`docs/cycles.md`), 제안이 그사이 바뀐 문단과 부딪치는지는 문단 버전으로 정해진다(`docs/proposals.md`). 이런 것을 열에 적으면 원래 자리와 어긋날 수 있다. 읽기가 돌려주는 상태에 함께 계산해 넣는다.
- 원래 자리에서 읽는 것(바뀐 원문의 `source_before.seen_at`, 메모의 `resolved`)도 읽기에서는 같은 말로 바꿔 준다: 본 원문은 `done`/`seen`, Done 메모는 `done`/`decided`.

## 2. 상태가 바뀌는 길

명령이 이 표를 지킨다. 표에 없는 길은 거절한다(400).

| 지금 | 갈 수 있는 곳 | 명령의 예 |
|---|---|---|
| `open` | `done`, `canceled` | `acceptProposal`, `takeInbox`, `keepIssue`, `dropWorkItem` |
| `done`, `canceled` | `open` | `reopenProposal`, `reopenInbox`, `reopenIssue`, `reopenWorkItem` |

- `done`에서 `canceled`로(또는 거꾸로) 바로 가지 않는다. 다시 열고 다시 정한다. 판단을 바꾼 것이 기록에 두 걸음으로 남는다.
- 다시 열면 `resolution`과 `closed_at`은 NULL로 돌아간다. 전의 판단은 `ops`에 남는다.
- 책이나 위키에 글을 넣으며 `done`이 된 것(받은 제안, 바구니에서 위키로 받은 것)은 다시 열지 않고 ⌘Z로 되돌린다. 다시 열기만 하면 넣은 글은 그대로인데 상태만 열려, 둘이 어긋난다. 그래서 `reopenProposal`과 `reopenInbox`는 `canceled`만 연다.

## 3. 모든 변경은 명령 하나

- 상태, 내용, 범위를 바꾸는 것은 모두 `writer.execute`의 명령이다. `ops`에 쓴 이(번역가, Claude, 편집자), 모델, 대화가 남고(`docs/records.md`), ⌘Z가 된다.
- 책의 값을 담는 `meta`의 새 키(마감, 일하는 날, AI 정책)도 명령으로 쓴다. 번역 원칙(`translator_principles`)은 `ops`를 거치지 않고 덮어쓰는데(`docs/settings.md` §2.3), 새 키는 그 길을 따르지 않는다: 내역서가 "언제부터 무엇을 허락했나"를 `ops`에서 읽는다. 읽을 때 모양을 검사하고(zod), 어긋나면 없는 것으로 본다.

## 4. 지우지 않는다

- 행을 지우는 명령을 두지 않는다. 그만두는 것은 `canceled`다. 작업 묶음도 그렇다.
- 거절한 제안, 버린 낱장, 그대로 둔 검사 결과가 남아야 학습 데이터가 된다(`docs/training-data.md`).

## 5. 문단에 딸린 행은 세 곳에 이름을 올린다

문단을 가리키는 열(`segment_id`)이 있는 새 표는 아래 세 곳에 함께 넣는다. 하나라도 빠지면 문단을 합치거나 판본을 옮길 때 연결이 끊긴다.

| 곳 | 하는 일 |
|---|---|
| `server/structure.ts`의 `BELONGING`과 `MOVE` | 문단을 합치고 나눌 때 행을 옮긴다. 원문 쪽 앵커가 있으면 글자 위치도 옮긴다 |
| `server/resync/plan.ts`의 `HOLDING` | 판본을 옮길 때 이 행이 달린 문단은 지우지 않고 지킨다 |
| `server/resync/plan.ts`의 인용 확인 | 원문의 말을 인용하는 행(앵커)은 새 판본에서 그 말을 찾는지 확인한다 |

`MOVE`는 행마다 문단 열 하나만 옮긴다. 그래서 새 표는 문단 열을 하나만 둔다(작업 묶음의 범위가 "자르는 점"인 까닭, `docs/cycles.md`).

## 6. 날짜

- 시각은 UTC로 저장한다(`created_at`, `closed_at`, 지금처럼).
- 날짜로 정하는 것(마감, 쉬는 날, 작업 묶음의 주)은 **한국 시간의 날짜**(`YYYY-MM-DD`)로 저장하고 센다. 주는 한국 시간의 월요일에 시작한다.

## 7. 번호

행의 번호는 지금처럼 SQLite가 매기는 정수다. 나중에 웹으로 열어도 서버 하나가 번호를 매기는 구조(`docs/architecture.md` §9)라 그대로 된다.

## 8. 테스트

| 무엇 | 어디 | 확인하는 것 |
|---|---|---|
| 상태의 길 | 표마다의 테스트 | §2에 없는 길은 거절된다. 다시 열면 이유와 때가 비워진다. ⌘Z |
| 세 곳 | `server/structure.test.ts`, `server/resync/plan.test.ts` | 새 표가 `BELONGING`, `HOLDING`에 있고 합치기·나누기·판본 옮기기에서 문단을 따라간다 |
| 날짜 | `server/cycles.test.ts` | 한국 시간 월요일 0시 앞뒤의 기록이 맞는 주에 든다 |
