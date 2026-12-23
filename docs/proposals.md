# 제안 — 번역가가 아닌 이가 쓴 글은 받기 전까지 책의 글이 아니다 (2026-12-24 설계, 구현 전)

fitz를 "번역계의 Linear"로 만드는 일의 규칙 하나: **번역가가 아닌 이(Claude, 편집자)가 쓴 글은 모두 제안이고, 번역가가 받아야 책의 글이 된다.** 이 문서는 그 제안의 모양과, Claude에게 허락하는 일의 단계와, 쓴 것의 기록을 정한다. 2026-12-23~24 인터뷰에서 정했다. 만들 때 이 문서를 같은 커밋에서 고친다.

왜 지금 정하나: 되돌리기 어려운 결정이다. 제안이 책에 바로 들어가느냐 따로 남느냐에 따라 데이터의 모양과, 그동안 쌓인 기록의 뜻이 달라진다.

## 1. 바탕이 된 결정

| 결정 | 뜻 |
|---|---|
| 출판 계약은 AI 초벌에 대해 회색지대 | 쓸 수는 있게 하되, 쓴 만큼 설명할 수 있어야 한다 |
| 범위는 설정으로 | Claude에게 허락할 일을 단계별로 켜고 끈다 (§3) |
| 책의 글은 늘 번역가의 손으로 | Claude의 글은 책에 바로 들어가지 않는다. 받거나, 고쳐서 받거나, 거절한다 |
| 쓴 것은 모두 기록 | 언제든 "AI 사용 내역서"를 뽑을 수 있다 (§5) |
| 편집자는 Word로 | 돌아온 docx의 변경 추적이 "편집자의 제안"으로 들어온다. Claude의 제안과 같은 자리, 같은 모양 (§4) |

## 2. 지금은 어떻게 되어 있나

- Claude의 쓰기 도구는 넷이다: 번역문(`updateSegment`, 늘 초벌 상태로), 역주 더하기(`addNote`), 역주 고치기(`setNote`), 용어집(`setGlossaryTerm`) (`server/agent/tools.ts`).
- 쓰기 전에 대화 안에 허락 카드가 뜬다: 전과 후를 보이고, **Allow**, **Always**(그 대화에서 그 도구는 다시 묻지 않음), **Deny**. 판정은 0단계부터 `agent_decision`에 남는다(묻지 않고 들어간 Always의 쓰기도 `asked = 0`으로).
- 즉 Allow는 이미 "제안을 받기"다. 다만 그 자리에서 바로 정해야 하고(대화가 기다린다), **Always를 고르면 번역문이 보지 않은 채 책에 들어간다.** 이것이 "책의 글은 늘 번역가의 손으로"와 어긋난다.
- 프로토타입의 `agent_suggestion` 표(문단, 구절, 바꿀 말, 이유, 기준 버전, open/accepted/dismissed)가 책에 남아 있다. 새 앱은 쓰지 않는다. 그대로 두고 손대지 않는다(옛 기록).

## 3. Claude에게 허락하는 일

| 단계 | Claude가 하는 일 | 기본값 | 책에 닿는 방식 |
|---|---|---|---|
| 1. 조사 | 바깥 자료를 찾아 위키 바구니에 넣기 (`docs/wiki-inbox.md`) | 켬 | 닿지 않음. 바구니에서 번역가가 받음 |
| 2. 검사 | 용어, 일관성, 빠진 주석 찾기 | 켬 | 닿지 않음. Triage의 검사 결과 (`docs/triage.md`) |
| 3. 구절 제안 | 고른 구절, 또는 검사가 찾은 곳에 다른 표현 몇 가지 | 켬 | 제안 |
| 4. 문단 초벌 | 미번역 문단의 초벌 | **번역가가 그 문단에서 부를 때만** | 제안 |

- **자리**: 책 DB의 `meta`(키 `ai_scope`, JSON). 계약은 책마다 다르니 책의 값이다. 백업되고 책과 함께 다닌다. 설정 창의 **Book** 섹션에서 고친다(`docs/cycles.md`와 같은 섹션).
- **서버가 지킨다**: 꺼진 단계의 도구는 Claude에게 주지 않는다(시스템 프롬프트로 부탁하는 것이 아니라 도구 목록에서 뺀다). 4단계는 번역가가 장 화면의 문단에서 **Draft with Claude**를 눌렀을 때 그 문단 하나에 대해서만 열린다. 그 밖의 대화에서는 번역문 쓰기 도구가 "구절 제안"으로만 동작한다.
- **Always는 용어집에만 남긴다.** 번역문과 역주는 책에 인쇄되는 글이라 늘 묻는다. 지금의 동작이 바뀌는 곳이다.

## 4. 제안의 모양

### 업계에서

| 도구 | 제안의 단위 | 받기 |
|---|---|---|
| Word 변경 추적 | 넣은 글, 지운 글 하나하나 | 하나씩 또는 모두 |
| Google Docs 제안 모드 | 제안 하나(넣기와 지우기의 묶음) | 하나씩 |
| GitHub의 suggested change | 줄 범위를 바꿀 글 | 하나씩, 또는 묶어서 한 커밋으로 |
| 번역 도구(Trados, memoQ)의 Word 검토 | 문단(세그먼트) 하나. Word에서 고친 것을 되읽으면 그 세그먼트가 바뀐다 | 문단마다. Trados는 내보낸 뒤 바뀐 세그먼트는 되읽지 않는다 |

출처: [Word 변경 추적](https://support.microsoft.com/en-us/office/accept-or-reject-tracked-changes-in-word-b2dac7d8-f497-4e94-81bd-d64e62eee0e8), [Google Docs 제안](https://developers.google.com/workspace/docs/api/how-tos/suggestions), [GitHub](https://docs.github.com/en/pull-requests/collaborating-with-pull-requests/reviewing-changes-in-pull-requests/incorporating-feedback-in-your-pull-request), [Trados의 Word 검토 되읽기](https://docs.rws.com/en-US/trados-studio-2022-sr2-1107960/importing-bilingual-reviewed-files-from-word-355848), [memoQ의 표 내보내기](https://docs-memoq-com.azurewebsites.net/current/en/Workspace/table-rtf-export-settings.html).

fitz의 단위는 **문단 하나**다. 문단은 이미 버전, 상태, 기록의 단위이고, 번역가가 판단하는 단위다. 제안이 구절 하나만 바꾸더라도 "이 문단을 이렇게"로 저장하고, 화면은 바뀐 낱말만 표시한다(`diff-words.tsx`). 편집자가 한 문단에 변경 추적을 여러 개 달았으면 그것은 한 제안이다. 하나씩 받기는 나중에 필요하면 더한다.

### 새 표 `proposal` (다음 책 버전)

| 열 | 뜻 |
|---|---|
| `id` | 번호 |
| `segment_id` | 그 문단. 문단에 딸린 표(`BELONGING`)에 넣는다 |
| `base_version` | 제안할 때 본 문단 버전 (0단계의 규칙) |
| `before_doc` | 그때의 번역문(없었으면 NULL) |
| `after_doc` | 제안한 번역문 전체 |
| `quote` | 구절 제안이면 바꾼 구절(화면의 표시용). 문단 전체면 NULL |
| `why` | 이유 한 줄(Claude), 또는 편집자의 그 문단 댓글 |
| `origin` | `chat`(대화 중), `draft`(문단에서 부른 초벌), `check`(검사가 찾은 곳), `docx`(돌아온 Word) |
| `state` | `open`, `accepted`(그대로 받음), `edited`(고쳐서 받음), `rejected`(거절), `stale`(그사이 문단이 바뀌어 맞지 않음) |
| `result_version` | 받았을 때 생긴 문단 버전. 고쳐서 받았으면 최종 글은 `translationAt(segment, result_version)`으로 찾는다 (0단계) |
| `created_at`, `decided_at` | 때(UTC) |

- **쓴 이는 열로 두지 않는다.** 제안을 만드는 것도 명령이라 `ops`에 쓴 이, 모델, 대화가 남는다. 다만 `ops.actor`에 **`editor`**를 더한다(지금은 `translator`, `agent`). 돌아온 docx를 읽어 만든 제안은 쓴 이가 편집자다.
- **받는 것은 번역가의 쓰기다.** `acceptProposal`은 `updateSegment`를 `actor: translator`로 부르고 제안의 상태를 바꾼다. 한 명령, 한 ⌘Z. 책에 들어간 글의 쓴 이는 늘 번역가이고, 그 글이 어느 제안에서 왔는지는 제안 표가 안다.
- **명령**: `propose`(Claude의 도구와 docx 읽기가 부름), `acceptProposal`(그대로, 또는 고친 글과 함께), `rejectProposal`, `reopenProposal`. 모두 `ops`에 남는다.
- **맞지 않게 된 제안**: 받을 때 문단 버전이 `base_version`과 다르면 바로 덮지 않는다(Trados도 내보낸 뒤 바뀐 세그먼트는 되읽지 않는다). 구절 제안이고 그 구절이 지금 글에도 정확히 한 번 있으면 그 자리에만 바꿔 보여 주고 받게 한다. 아니면 `stale`로 두고 "그사이 바뀜"을 보인다.
- **지우지 않는다.** 거절한 것도 남는다. `docs/training-data.md`의 규칙: 무엇을 거절했는지가 가장 값진 기록이다.

### 돌아온 docx에서 문단을 알아보는 법 (원고 넘기기에서 자세히)

편집자가 고친 문단이 책의 어느 문단인지 알아야 한다. 업계의 방법과 그 약점:

| 방법 | 약점 |
|---|---|
| Word가 문단마다 매기는 `w14:paraId` | 명세는 "한 문서 안에서 유일"이라고만 한다. 고치고 저장한 뒤에도 남는다는 보장이 없다 ([MS-DOCX](https://learn.microsoft.com/en-us/openspecs/office_standards/ms-docx/a0e7d2e2-2246-44c6-96e8-1cf009823615)) |
| 책갈피 | 그 글을 지우거나 통째로 바꾸면 책갈피도 사라진다 |
| 잠근 내용 컨트롤(`w:sdt`, 꼬리표 = 문단 번호) | 지울 수 없게 잠그고 안의 글은 고칠 수 있다. 가장 잘 남는다 |
| 보이는 번호(memoQ는 1pt 글자) | 표 모양의 원고에 맞는다. 책 모양의 원고에는 거슬린다 |

정한 것: **문단마다 잠근 내용 컨트롤에 문단 번호를 넣고, 되읽을 때 내보낸 때의 글과 견주어 한 번 더 확인한다**(번역 도구들도 번호에 글의 비교를 더한다). 번호가 없거나 맞지 않는 문단은 제안으로 만들지 않고 "알아보지 못함"으로 보인다. 실제 Word(Mac)에서 편집자처럼 고쳐 보고 남는지 원고 넘기기를 만들 때 확인한다.

### 대화 안의 허락 카드와의 관계

카드는 그대로 둔다. 대화 중에 Claude가 번역문을 쓰면 카드가 뜨고, 번역가가 그 자리에서 정한다. 다만 이제 카드 하나가 곧 제안 하나다.

| 카드에서 | 제안은 |
|---|---|
| 뜸 | `propose` (`origin = chat`, `open`) |
| Allow | `acceptProposal` (`accepted`) |
| Deny | `rejectProposal` (`rejected`) |
| 답하지 않고 대화가 끝남 | `open`인 채 Triage로 간다. 나중에 받을 수 있다 |

그래서 Claude의 번역문은 대화에서 바로 정하든, 나중에 Triage에서 정하든 같은 표에 남는다. 편집자의 제안은 늘 Triage로 온다.

## 5. AI 사용 내역서

출판사가 "AI를 어디에 얼마나 썼나요?"라고 물을 때 답하는 기록이다. 새로 모으는 것은 없다. 제안 표, `agent_decision`, `ops`에서 뽑는다.

| 칸 | 재료 |
|---|---|
| 허락한 범위와 바뀐 때 | `ai_scope`를 고친 기록 |
| 문단마다: Claude의 제안이 있었나, 어떤 종류(구절, 초벌), 받았나·고쳐 받았나·거절했나 | `proposal` |
| 문단마다: 지금 글에 Claude의 글이 얼마나 남았나 | 받은 제안의 글과 지금 글의 낱말 비교 |
| Claude가 쓴 역주, 용어 | `ops`의 `actor = agent` |
| 모델과 대화 | `ops.model`, `ops.conversation_id` (0단계) |

- 기기 밖으로 보내지 않는다. 번역가가 뽑아 직접 건넨다.

## 6. 넣지 않는 것

| 넣지 않는 것 | 왜 |
|---|---|
| 담당, "Claude에게 맡기기" | 혼자 쓰는 도구다. Claude는 쓴 이로 남는다 |
| 여러 문단 한꺼번에 받기 | 먼저 하나씩. 쌓여서 버거워지면 더한다 |
| 먼저 쓰고 나중에 검토 | "책의 글은 늘 번역가의 손으로"와 어긋난다 |
| 한 문단 안의 변경 추적을 하나씩 받기 | 처음에는 문단 단위. 필요해지면 더한다 |
| 편집자의 fitz 접속(웹 협업) | 지금은 Word로 (인터뷰 결정 15). 데이터는 같으니 입구만 나중에 더할 수 있다 |

## 7. 테스트

| 무엇 | 어디 | 확인하는 것 |
|---|---|---|
| 옮기기 | `server/migrate.test.ts` | 바로 앞 버전의 책이 이 버전이 되고, `ops.actor`가 `editor`를 받고, 다른 표가 그대로다 |
| 제안 | `server/proposals.test.ts` | 만들기, 그대로 받기, 고쳐 받기, 거절, ⌘Z. 받은 글의 쓴 이는 번역가. 그사이 바뀐 문단: 구절이 남아 있으면 그 자리에, 아니면 `stale` |
| 허락 범위 | `server/agent/tools.test.ts` | 꺼진 단계의 도구는 주어지지 않는다. 초벌은 부른 문단에만. 번역문과 역주에는 Always가 없다 |
| 카드 | `server/agent/host.test.ts` | 카드 하나가 제안 하나. 답 없이 끝난 대화의 제안은 `open`으로 남는다 |
| 내역서 | `server/proposals.test.ts` | 문단마다 제안의 수와 판정, 남은 낱말 비율 |
| 화면 | `e2e/proposals.spec.ts` (하나) | Triage에서 Claude의 제안을 `1`로 받으면 번역문이 바뀌고 ⌘Z로 돌아온다 |
