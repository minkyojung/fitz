# 제안과 AI 정책 — 번역가가 아닌 이가 쓴 글은 받기 전까지 책의 글이 아니다 (2026-12-24 설계, 12-25 고침, 구현 전)

fitz를 "번역계의 Linear"로 만드는 일의 규칙 하나: **번역가가 아닌 이(Claude, 편집자)가 쓴 글은 모두 제안이고, 번역가가 받아야 책의 글이 된다.** 이 문서는 그 제안의 모양, Claude에게 허락하는 일의 정책, 쓴 것의 기록을 정한다. 2026-12-23~24 인터뷰에서 정했고, 12-25 검토에서 고쳤다(정책 표, 대상에 역주, 세 갈래 합치기, 편집자의 댓글). 상태, 상태가 바뀌는 길, 지우지 않음, 문단에 딸린 행은 새 표들의 공통 규칙(`docs/states.md`)을 따른다. 만들 때 이 문서를 같은 커밋에서 고친다.

왜 지금 정하나: 되돌리기 어려운 결정이다. 제안이 책에 바로 들어가느냐 따로 남느냐에 따라 데이터의 모양과, 그동안 쌓인 기록의 뜻이 달라진다.

## 1. 바탕이 된 결정

| 결정 | 뜻 |
|---|---|
| 출판 계약은 AI 초벌에 대해 회색지대 | 쓸 수는 있게 하되, 쓴 만큼 설명할 수 있어야 한다 |
| 범위는 설정으로 | Claude에게 허락할 일을 정책 표 하나로 정한다 (§3) |
| 책의 글은 늘 번역가의 손으로 | Claude의 글은 책에 바로 들어가지 않는다. 받거나, 고쳐서 받거나, 거절한다 |
| 쓴 것은 모두 기록 | 언제든 "AI 사용 내역서"를 뽑을 수 있다 (§6) |
| 편집자는 Word로 | 돌아온 docx의 변경 추적이 "편집자의 제안"으로 들어온다. Claude의 제안과 같은 표, 같은 모양 (§5) |

## 2. 지금은 어떻게 되어 있나

- Claude의 쓰기 도구는 넷이다: 번역문(`updateSegment`, 늘 초벌 상태로), 역주 더하기(`addNote`), 역주 고치기(`setNote`), 용어집(`setGlossaryTerm`) (`server/agent/tools.ts`).
- 쓰기 전에 대화 안에 허락 카드가 뜬다: 전과 후를 보이고, **Allow**, **Always**(그 대화에서 그 도구는 다시 묻지 않음), **Deny**. 판정은 0단계부터 `agent_decision`에 남는다(묻지 않고 들어간 Always의 쓰기도 `asked = 0`으로).
- 즉 Allow는 이미 "제안을 받기"다. 다만 그 자리에서 바로 정해야 하고(대화가 기다린다), **Always를 고르면 번역문이 보지 않은 채 책에 들어간다.** 이것이 "책의 글은 늘 번역가의 손으로"와 어긋난다. 무엇을 물을지가 코드에 박혀 있어(`host.ts`의 `always` 집합) 바꾸려면 코드를 고쳐야 한다.
- 프로토타입의 `agent_suggestion` 표(문단, 구절, 바꿀 말, 이유, 기준 버전, open/accepted/dismissed)가 책에 남아 있다. 새 앱은 쓰지 않는다. 그대로 두고 손대지 않는다(옛 기록).

## 3. AI 정책: Claude에게 허락하는 일을 표 하나로

"Always를 어디에 둘까"와 "어디까지 허락할까"는 같은 물음이다. 그래서 행동마다 값 하나를 두는 **정책 표**로 합친다. "Always"는 그 값 중 하나(`auto`)일 뿐이다.

| 행동 | 하는 일 | 고를 수 있는 값 | 기본값 |
|---|---|---|---|
| `research` | 바깥 자료를 찾아 위키 바구니에 넣기 (`docs/wiki-inbox.md`) | `off`, `on` | `on` |
| `check` | 용어, 일관성, 빠진 주석 찾기 → Triage (`docs/triage.md`) | `off`, `on` | `on` |
| `phrase` | 고른 구절이나 검사가 찾은 곳에 다른 표현 | `off`, `propose` | `propose` |
| `draft` | 미번역 문단의 초벌 | `off`, `on_call` | `on_call` |
| `note` | 역주를 더하거나 고치기 | `off`, `propose`, `ask` | `ask` |
| `glossary` | 용어집 고치기 | `off`, `ask`, `auto` | `ask` |

| 값 | 뜻 |
|---|---|
| `off` | 그 도구를 Claude에게 주지 않는다 |
| `on` | 책에 닿지 않는 일이라 그냥 한다 (바구니, Triage로 간다) |
| `propose` | 제안을 만든다. 대화에 카드를 띄우지 않고 Triage로 보낸다 |
| `ask` | 대화에 카드를 띄워 그 자리에서 묻는다. 카드 하나가 제안 하나다 (§4) |
| `on_call` | 번역가가 장 화면의 그 문단에서 **Draft with Claude**를 눌렀을 때 그 문단 하나에만 열린다. 결과는 카드(제안) |
| `auto` | 묻지 않고 쓴다. 기록은 남는다 |

- **고칠 수 없는 선**: 번역문(`phrase`, `draft`)과 역주(`note`)에는 `auto`가 없다. 책에 인쇄되는 글이기 때문이다. 정책의 모양(zod)이 이것을 막는다: 저장할 수도, 읽을 수도 없다.
- **자리**: 책 DB의 `meta`(키 `ai_policy`, JSON). 계약은 책마다 다르니 책의 값이다. 백업되고 책과 함께 다닌다.
- **명령으로만 쓴다**: `setAiPolicy`. `ops`에 남아 내역서가 "언제부터 무엇을 허락했나"를 읽는다(`docs/states.md` §3). 번역 원칙처럼 덮어쓰지 않는다.
- **서버의 한 곳이 판단한다**: `policyFor(action)` 하나가 정책을 읽고, 도구 목록(무엇을 Claude에게 주나)과 허락 카드(물을지, 제안으로 보낼지, 쓸지)가 모두 그것을 따른다. 시스템 프롬프트로 부탁하는 것이 아니라 도구 목록에서 뺀다. 지금 대화마다 쌓이는 `always` 집합은 없어진다.
- 화면: 설정 창의 **Book** 섹션(`docs/cycles.md`와 같은 섹션)에 행동마다 한 줄.

## 4. 제안의 모양

### 업계에서

| 도구 | 제안의 단위 | 받기 |
|---|---|---|
| Word 변경 추적 | 넣은 글, 지운 글 하나하나 (`w:ins`, `w:del`, 쓴 이와 때) | 하나씩 또는 모두 |
| Google Docs 제안 모드 | 제안 하나(넣기와 지우기의 묶음, 제안 번호가 댓글 스레드와 같다) | 하나씩 |
| GitHub의 suggested change | 줄 범위를 바꿀 글 | 하나씩, 또는 묶어서 한 커밋으로 |
| 번역 도구(Trados, memoQ)의 Word 검토 | 문단(세그먼트) 하나. Word에서 고친 것을 되읽으면 그 세그먼트가 바뀐다 | 문단마다. Trados는 내보낸 뒤 바뀐 세그먼트는 되읽지 않는다 |

출처: [Word 변경 추적](https://support.microsoft.com/en-us/office/accept-or-reject-tracked-changes-in-word-b2dac7d8-f497-4e94-81bd-d64e62eee0e8), [Google Docs 제안](https://developers.google.com/workspace/docs/api/how-tos/suggestions), [GitHub](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/reviewing-changes-in-pull-requests/incorporating-feedback-in-your-pull-request), [Trados의 Word 검토 되읽기](https://docs.rws.com/en-US/trados-studio-2022-sr2-1107960/importing-bilingual-reviewed-files-from-word-355848), [memoQ의 표 내보내기](https://docs-memoq-com.azurewebsites.net/current/en/Workspace/table-rtf-export-settings.html).

fitz의 단위는 **글 하나**다: 문단의 번역문, 또는 역주 하나의 번역된 글. 문단은 이미 버전, 상태, 기록의 단위이고 번역가가 판단하는 단위다. 제안이 구절 하나만 바꾸더라도 "이 글을 이렇게"로 저장하고, 화면은 바뀐 낱말만 표시한다(`diff-words.tsx`). 편집자가 한 문단에 변경 추적을 여러 개 달았으면 그것은 한 제안이다. 하나씩 받기는 나중에 필요하면 더한다.

### 대상: 번역문과 역주

편집자는 Word에서 본문만이 아니라 역주(각주로 나간 글)도 고친다. Claude도 역주를 고친다(`setNote`). 그래서 제안의 대상은 둘이다.

| `target` | 대상 | 맞는지 확인하는 법 |
|---|---|---|
| `translation` | 문단의 번역문(`segment.target_doc`) | 문단 버전(`base_version`) |
| `note` | 역주 하나의 번역된 글(`note.body_target`, `note_id`) | 그때의 글(`before`)과 지금 글을 견줌. 역주에는 버전이 없다 |

### 새 표 `proposal` (다음 책 버전)

| 열 | 뜻 |
|---|---|
| `id` | 번호 |
| `target` | `translation` 또는 `note` |
| `segment_id` | 그 문단(역주면 역주가 달린 문단). 문단에 딸린 행이라 세 곳에 이름을 올린다(`docs/states.md` §5) |
| `note_id` | 역주면 그 역주. 번역문이면 NULL |
| `base_version` | 제안할 때 본 문단 버전 (0단계의 규칙) |
| `before` | 그때의 글(번역문은 문서 JSON, 역주는 글). 없었으면 NULL |
| `after` | 제안한 글 전체 |
| `quote` | 구절 제안이면 바꾼 구절(화면의 표시용). 글 전체면 NULL |
| `why` | 이유 한 줄(Claude), 또는 편집자가 그 문단에 단 댓글의 첫 줄 |
| `origin` | `chat`(대화 중), `draft`(문단에서 부른 초벌), `check`(검사가 찾은 곳), `docx`(돌아온 Word) |
| `state`, `resolution`, `closed_at` | 공통 규칙(`docs/states.md` §1). `done`이면 `accepted`(그대로) 또는 `edited`(고쳐서), `canceled`면 `rejected` |
| `result_version` | 받았을 때 생긴 문단 버전. 고쳐서 받았으면 최종 글은 `translationAt(segment, result_version)`으로 찾는다 (0단계) |
| `created_at` | 때(UTC) |

- **쓴 이는 열로 두지 않는다.** 제안을 만드는 것도 명령이라 `ops`에 쓴 이, 모델, 대화가 남는다. `ops.actor`에 **`editor`**를 더한다(지금은 `translator`, `agent`). 돌아온 docx를 읽어 만든 제안의 쓴 이는 편집자다.
- **받는 것은 번역가의 쓰기다.** `acceptProposal`은 한 명령 안에서 번역문(`updateSegment`)이나 역주(`setNote`)를 `actor: translator`로 쓰고 제안의 상태를 바꾼다. 한 명령, 한 ⌘Z. 책에 들어간 글의 쓴 이는 늘 번역가이고, 그 글이 어느 제안에서 왔는지는 제안 표가 안다.
- **명령**: `propose`(Claude의 도구와 docx 읽기가 부름), `acceptProposal`(그대로, 또는 고친 글과 함께), `rejectProposal`, `reopenProposal`. 상태의 길은 공통 규칙대로다.

### 그사이 글이 바뀌었을 때: 세 갈래 합치기

같은 문단에 제안이 여럿일 수 있다(Claude와 편집자). 하나를 받으면 나머지는 옛 글을 보고 만든 것이 된다. 번역가가 그사이 직접 고쳤을 수도 있다. git이 브랜치를 합치는 방법을 쓴다.

```
그때의 글 (before)  ──→ 제안의 글 (after)
        │
        └──→ 지금의 글 (current)
```

1. 지금 글이 그때 글과 같으면 그대로 받는다.
2. 다르면 낱말 단위로 "그때 → 제안"의 바뀐 곳과 "그때 → 지금"의 바뀐 곳을 견준다. 겹치지 않으면 제안의 바뀐 곳을 지금 글에 얹은 글을 보이고, 그것으로 받게 한다.
3. 겹치면 받지 않고 **"그사이 바뀜"**으로 보인다. 번역가는 제안을 보고 직접 고치거나(`edited`) 거절한다.

- 이것은 읽을 때 정한다. "그사이 바뀜"을 상태로 저장하지 않는다(`docs/states.md` §1): 지금 글이 다시 바뀌면 답도 바뀐다.
- 합치기는 글자(텍스트)로 한다. 번역문은 꾸밈(기울임 등)이 있는 문서라, 바뀐 곳에 꾸밈이 걸려 있으면 합치지 않고 "그사이 바뀜"으로 둔다. 틀리게 합치는 것보다 사람에게 넘기는 것이 낫다.
- Trados도 내보낸 뒤 바뀐 세그먼트는 되읽지 않는다. fitz는 겹치지 않는 경우를 살려 한 걸음 더 간다.

### 대화 안의 허락 카드와의 관계

카드는 그대로 둔다. 정책이 `ask`인 행동(§3)에서 카드가 뜨고, 카드 하나가 곧 제안 하나다.

| 카드에서 | 제안은 |
|---|---|
| 뜸 | `propose` (`origin = chat`, `open`) |
| Allow | `acceptProposal` (`done`/`accepted`) |
| Deny | `rejectProposal` (`canceled`/`rejected`) |
| 답하지 않고 대화가 끝남 | `open`인 채 Triage로 간다. 나중에 받을 수 있다 |

Claude의 글은 대화에서 바로 정하든, 나중에 Triage에서 정하든 같은 표에 남는다. 편집자의 제안은 늘 Triage로 온다. `agent_decision`은 그대로 카드의 기록으로 남는다(어느 카드가 어느 제안인지는 `tool_use_id`로 잇는다).

## 5. 편집자와 Word

### 주고받는 것

| 파일 | 내용 | 편집자가 |
|---|---|---|
| 원고.docx | 한국어 번역, 역주(각주). 책 모양 | 변경 추적으로 고치고 댓글을 단다. **고치는 유일한 파일** |
| 대조.pdf | 왼쪽 원문, 오른쪽 번역. 장 제목과 문단 번호 | 원문이 궁금할 때만 연다. 돌아오지 않는다 |

둘 다 fitz에서 뽑는다. 원본은 fitz 하나다. 조판이 시작되면 원본은 출판사의 조판 파일로 넘어가고, 그 뒤의 교정은 fitz로 되돌리지 않는다.

### 돌아오는 것

| 돌아온 것 | fitz에서 |
|---|---|
| 본문의 변경 추적 | 문단마다 제안 하나 (`target = translation`, `origin = docx`, 쓴 이 = 편집자) |
| 각주의 변경 추적 | 역주마다 제안 하나 (`target = note`) |
| 편집자의 새 Word 댓글 | 메모 표(`comment`)에 `author = editor`, 그 문단의 그 구절에. 안 끝난 것은 Triage에 온다(`docs/triage.md` §1). `comment.author`에 `editor`를 더한다 |
| External 메모(Word 댓글로 나간 것)에 단 답글 | 그 메모의 답글(`comment.parent_id`, 이미 있는 열) |

### 돌아온 docx에서 문단을 알아보는 법

편집자가 고친 문단이 책의 어느 문단인지 알아야 한다. 업계의 방법과 그 약점:

| 방법 | 약점 |
|---|---|
| Word가 문단마다 매기는 `w14:paraId` | 명세는 "한 문서 안에서 유일"이라고만 한다. 고치고 저장한 뒤에도 남는다는 보장이 없다 ([MS-DOCX](https://learn.microsoft.com/en-us/openspecs/office_standards/ms-docx/a0e7d2e2-2246-44c6-96e8-1cf009823615)) |
| 책갈피 | 그 글을 지우거나 통째로 바꾸면 책갈피도 사라진다 |
| 잠근 내용 컨트롤(`w:sdt`, 꼬리표 = 문단 번호) | 지울 수 없게 잠그고 안의 글은 고칠 수 있다. 가장 잘 남는다 |
| 보이는 번호(memoQ는 1pt 글자) | 표 모양의 원고에 맞는다. 책 모양의 원고에는 거슬린다 |

정한 것: **문단마다 잠근 내용 컨트롤에 문단 번호를 넣고, 되읽을 때 내보낸 때의 글과 견주어 한 번 더 확인한다**(번역 도구들도 번호에 글의 비교를 더한다). 내보낸 때의 글은 내보낼 때의 문단 버전으로 찾는다(`translationAt`). 번호가 없거나 맞지 않는 문단은 제안으로 만들지 않고 "알아보지 못함"으로 보인다. 실제 Word(Mac)에서 편집자처럼 고쳐 보고 남는지를 원고 넘기기의 첫 일로 확인한다.

## 6. AI 사용 내역서

출판사가 "AI를 어디에 얼마나 썼나요?"라고 물을 때 답하는 기록이다. 새로 모으는 것은 없다. 제안 표, `agent_decision`, `ops`에서 뽑는다.

| 칸 | 재료 |
|---|---|
| 허락한 정책과 바뀐 때 | `setAiPolicy`의 `ops` 기록 |
| 문단마다: Claude의 제안이 있었나, 어떤 종류(구절, 초벌), 받았나·고쳐 받았나·거절했나 | `proposal` |
| 문단마다: 지금 글에 Claude의 글이 얼마나 남았나 | 받은 제안의 글과 지금 글의 낱말 비교 |
| Claude가 쓴 용어 | `ops`의 `actor = agent` |
| 모델과 대화 | `ops.model`, `ops.conversation_id` (0단계) |

기기 밖으로 보내지 않는다. 번역가가 뽑아 직접 건넨다.

## 7. 넣지 않는 것

| 넣지 않는 것 | 왜 |
|---|---|
| 담당, "Claude에게 맡기기" | 혼자 쓰는 도구다. Claude는 쓴 이로 남는다 |
| 여러 문단 한꺼번에 받기 | 먼저 하나씩. 쌓여서 버거워지면 더한다 |
| 먼저 쓰고 나중에 검토 | "책의 글은 늘 번역가의 손으로"와 어긋난다 |
| 한 문단 안의 변경 추적을 하나씩 받기 | 처음에는 글 단위. 필요해지면 더한다 |
| 편집자의 fitz 접속(웹 협업) | 지금은 Word로 (인터뷰 결정 15). 데이터는 같으니 입구만 나중에 더할 수 있다 |

## 8. 테스트

| 무엇 | 어디 | 확인하는 것 |
|---|---|---|
| 옮기기 | `server/migrate.test.ts` | 바로 앞 버전의 책이 이 버전이 되고, `ops.actor`와 `comment.author`가 `editor`를 받고, 다른 표가 그대로다 |
| 정책 | `server/policy.test.ts` | 기본값, 값마다의 동작, 번역문과 역주의 `auto`는 저장도 읽기도 안 됨, 명령으로 저장되고 ⌘Z |
| 도구와 카드 | `server/agent/tools.test.ts`, `server/agent/host.test.ts` | `off`인 도구는 주어지지 않는다. `propose`는 카드 없이 Triage로. 초벌은 부른 문단에만. 카드 하나가 제안 하나, 답 없이 끝난 대화의 제안은 `open` |
| 제안 | `server/proposals.test.ts` | 만들기, 그대로 받기, 고쳐 받기, 거절, ⌘Z, 상태의 길. 받은 글의 쓴 이는 번역가. 번역문과 역주 둘 다 |
| 세 갈래 합치기 | `server/proposals.test.ts` | 같음, 겹치지 않음(얹어서 받음), 겹침(그사이 바뀜), 꾸밈이 걸림(그사이 바뀜). 같은 문단의 두 제안 중 하나를 받은 뒤 다른 하나 |
| 문단에 딸린 행 | `server/structure.test.ts`, `server/resync/plan.test.ts` | 합치기와 나누기, 판본 옮기기 |
| 내역서 | `server/proposals.test.ts` | 문단마다 제안의 수와 판정, 남은 낱말 비율, 정책이 바뀐 때 |
| 화면 | `e2e/proposals.spec.ts` (하나) | Triage에서 Claude의 제안을 `1`로 받으면 번역문이 바뀌고 ⌘Z로 돌아온다 |
