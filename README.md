# fitz

영어 책을 한국어로 번역하는 맥 전용 1인용 데스크톱 앱. Claude가 조수로 붙는다. 두 단계로 일한다: Review(스캔한 쪽과 추출된 원문을 대조해 고침)와 Translate(번역). 이 브랜치는 프로토타입의 번역 데이터를 그대로 이어받는 제품판이다.

## 시작하기

```sh
pnpm install          # 루트와 app/ 을 함께 설치한다
scripts/dev-data.sh   # 개발용 사본을 dev-data/ 에 만든다 (원본은 읽기만 한다). 없어도 검사는 돈다: 데모 책으로 돌고, 실제 책에 대한 테스트는 건너뛴다 (docs/testing.md §6)
scripts/test-book.sh  # 테스트 전용 고정본 dev-data/test/book.db 를 개발용 사본에서 한 번 떠 둔다 (다시 뜨려면 --refresh)
pnpm exec playwright install chromium   # 브라우저 테스트용 Chromium (한 번만)
pnpm check            # 타입 검사, 린트, 화면과 사이트 빌드, 테스트 (Electron의 Node, 브라우저). 창은 뜨지 않는다. PR마다 GitHub Actions가 돌린다
pnpm test:app:built   # 진짜 Electron 앱 테스트, 설치본이 실행하는 묶은 파일(dist/shell.mjs, dist/server.mjs)로. 창이 여러 번 뜨므로 PR 전에만 돌린다 (Octave의 browser 검사에 들어 있다). 화면이 빌드돼 있어야 한다
pnpm test:app         # 같은 테스트를 묶지 않은 .ts 로. 만드는 중에 빨리 볼 때만 쓴다
pnpm dist             # 설치본을 만든다: release/fitz-<버전>-arm64.dmg (electron-builder.yml). 아직 인증서로 서명하지 않아 만든 맥에서만 열린다
pnpm dev              # 앱을 띄운다 (화면을 빌드하고 Electron 창을 연다). 처음 켜면 dev-data/ 의 사본을 마이그레이션한다
                      # scripts/dev-data.sh --force 는 쓰지 않는다: 프로토타입의 책(가제본)에서 다시 떠 와서 출판사 PDF로 옮긴 것이 사라진다 (docs/resync.md)
FITZ_HOME=~/.fitz pnpm dev   # 번역자의 실제 책으로 띄운다. 설치한 앱과 같은 자리를 쓴다: 책은 ~/.fitz/book/, 설정과 대화는 ~/.fitz/ (server/places.ts)
pnpm run server       # 서버만 띄운다. 출력된 주소를 브라우저로 연다 (화면은 app/ 에서 pnpm build 한 것)
                      # `run`을 빼면 안 된다: `pnpm server`는 이름이 같은 pnpm 자체 명령이라 아무것도 띄우지 않는다
```

## 폴더

| 폴더 | 내용 |
|---|---|
| `electron/` | 셸. 창을 열고 서버를 띄우고 끈다 |
| `server/` | 앱 로직. 책 DB를 읽는다 |
| `shared/` | 화면과 서버가 함께 쓰는 메시지 규약 |
| `app/` | 화면 (React + Vite, shadcn 디자인 시스템, TipTap 편집기) |
| `e2e/` | 진짜 서버와 화면을 브라우저로, 그리고 진짜 Electron 앱을 띄워 확인하는 테스트 (Playwright) |
| `scripts/` | 개발 도구 |
| `db/schema.sql` | 기존 책 DB의 스키마 |
| `dev-data/` | 개발용 사본 (git 밖) |

## 문서

- `docs/stack.md` — 무엇으로 짓는지와 이유
- `docs/data-contract.md` — 기존 책 DB를 읽고 쓸 때 지킬 것
- `docs/review.md` — 검수 화면
- `docs/resync.md` — 책을 다른 판(출판사의 최종 PDF)으로 옮기기
- `docs/assistant.md` — 번역 조수(Claude): 원칙, 구조, SDK 설정, 순서
- `docs/agent-messages.md` — Claude가 보내는 메시지 전부와, 조수 패널에서 무엇을 어떤 컴포넌트로 보여주나
- `docs/architecture.md` — 방향과 근거
- `docs/structure-review.md` — 지금 구조의 점검: As-Is, To-Be, 근거, 순서
- `docs/testing.md` — 테스트 원칙: 개발 중엔 관련된 것만, PR 전에 전체
