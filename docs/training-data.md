# Training data from the translator's work — design note (2026-12-12)

How the translator's work in fitz could become training data for an open-weight translation model, and what is
missing for that. Nothing of the pipeline is built. What exists is the app's own record of the work, and one script
that counts it (`scripts/edit-stats.ts`, §6).

Claims about fitz cite the file they come from. Claims about methods and prior work carry a number in brackets that
points to §7, where every source is listed with its URL. Each was opened on 2026-12-12; what a source's page did not
show is said to be not verified. This note is not legal advice.

## 1. What fitz records today

Everything below is in the book's SQLite database (`book.db`), on the translator's Mac, except the egress log and
Claude Code's conversation files, which are beside it on the same Mac.

| Record | What is captured | Grain | What is not captured |
|---|---|---|---|
| **`ops`**, the edit log (`server/commands.ts`, `db/schema.sql`) | Every change to the book is one command run in a transaction and logged: `name`, `params` (the change as made, replayable), `inverse_name` / `inverse_params` (what undoes it), `segment_ids`, `actor` (`translator` for the page's requests, `agent` for Claude's tools), `tool_use_id` (for Claude's changes, the id of the tool call), `undone`, `created_at` (UTC, to the second). For a translation (`updateSegment`), `params` holds the whole new translation document and the source as it was then, and `inverse_params` the whole previous translation. | One row per saved edit. The editor hands over a paragraph once, when it is left (blur, Tab, ⌘Enter; `app/src/components/segment-editor.tsx`), so one row is one editing session on one paragraph. | Keystrokes, time spent, the states in between. Undo is not a row: it sets `undone = 1`, and a writer's undone rows are **deleted** when that writer makes a new change (the end of redo); ids of deleted rows can be used again (`docs/data-contract.md` §5). Which model made a write, for rows from before book version 7: since then Claude's rows carry `conversation_id` and `model`, the model the conversation ran at as the write was made (`docs/records.md` §3.1). Rows at or below `meta.undo_floor` are history from before this app, or from before the book moved to another edition (`server/resync/apply.ts` raises the floor). |
| **`segment_version`** | The translation a change replaced, each time a paragraph's translation is replaced (also by undo, and by Claude's writes). `segment_id`, `target_doc`, `saved_at`; since book version 7 also `version`, the paragraph's version when it was replaced, and a row with no `target_doc` where a first translation is written, so that a paragraph's version finds the translation of its time (`translationAt` in `server/book.ts`, `docs/records.md` §3.4). | One row per replaced translation. | Who wrote the replaced text, which change replaced it. Rows from before version 7 have no `version`. Not sound across a split or a join. |
| **Paragraph status** (`segment.status`) | `untranslated` → `draft` → `reviewed` / `final`. Claude writes only drafts, and a write to a reviewed or final paragraph puts it back to draft; only the translator moves a paragraph up (`docs/assistant.md` §1, principle 4). ⌘Enter in the editor sets `reviewed` (`app/src/hooks/use-segment-edits.ts`). Status changes are logged in `ops` like any change. | Per paragraph. | A reason. `verified` is a check of the source against the scan, not of the translation. |
| **`draft`** (migrations 2–3, `server/migrate.ts`) | What is being typed, one row per paragraph and side, handed on 300 ms after typing rests (`segment-editor.tsx`). | The latest only. Deleted when the edit is saved or dropped. | Any history. Never in `ops`. |
| **Translation memos** (`comment` rows; `server/memos.ts`, `docs/understanding.md` §2.2) | Words of the source or the translation the memo is on (a text anchor), the memo's text, its kind (Meaning: how the source is read; Fact: whether it is so; Wording: how it is put in Korean), whether it is Done ("decided, and the reason is written"), whether it is External (goes to the editor as a Word comment) or Internal. Adding and changing a memo is logged in `ops`. | Per memo. | For memos from before book version 7, which version of the translation the memo explains; since then a memo keeps the version its paragraph had when its words or its being Done were last settled (`comment.version`, `docs/records.md` §3.3). A memo moves no paragraph version and names no `ops` row. New memos are always written as the translator's (`author = 'translator'`); Claude has no memo tool. Comments from the prototype have no kind until one is given. |
| **Notes** (`note`; `server/notes.ts`) | Author's notes (the English, its Korean, where it is placed in the translation) and translator's notes (text, place). Claude can add a translator's note and write a note's text, through the approval card. | Per note. | Who wrote a note is only in `ops.actor`, not on the row. |
| **Glossary** (`glossary`; `server/glossary.ts`) | Term, agreed Korean form (`''` = not decided), other accepted forms, kind. Changes logged in `ops`; Claude can set a term through the approval card. Whether a translation uses the agreed form is checked by `shared/glossary-rule.ts`. | Per term; its history in `ops`. | Where a term occurs (found by searching the source when needed). |
| **Claude's writes and the approval card** (`server/agent/tools.ts`, `server/agent/host.ts`) | Five write tools: `set_translation`, `edit_translation`, `set_glossary_term`, `add_translator_note`, `set_note`. Each is worked out first and shown as before / after; the translator answers allow or deny (until 2026-12-26 also always: this tool, this conversation). Since then, what the book's rules turn off and any write in a read-only conversation is refused unasked and not kept, and a glossary term the rules let in unasked is made without a card (`docs/proposals.md` §3). An allowed write is made as `actor = 'agent'` with its `tool_use_id`. Claude's writes can be taken back from a chosen turn on (`undoAgent`), which marks them undone. The prototype asked the same way (its `docs/agent.md`). | Per write. | Decisions from before book version 7: a declined write left nothing in the book. Since then every answer is kept in `agent_decision` with what was proposed (the tool call's arguments and the card's before / after), the paragraph's version, the conversation and the model, and whether the card was shown (`asked`: 0 for a write made without a card: under "always" before 2026-12-26, under the glossary's `auto` since) (`docs/records.md` §3.2). There is no "edit, then accept": the translator can accept and then edit, which shows in `ops` as Claude's row followed by the translator's. |
| **Turns and conversations** (`agent_turn`, `agent_conversation`; `server/agent/records.ts`) | Per turn: how it ended, time, cost, and the app's check verdict (glossary forms and note places, with how many times Claude was sent back; `docs/assistant.md` §7). Per conversation: its model and effort as last chosen. | Per turn. | What was said: that is in Claude Code's conversation file. Which tool calls belong to which turn. |
| **Egress log** (`agent/egress.jsonl`; `server/agent/egress.ts`, `docs/assistant.md` §12) | For each message, context note and tool answer sent to the model: time, conversation, kind, tool, tool call id, bytes, SHA-256. | Per item sent. | The words. It proves what left the Mac, and its hashes let an exporter check which text in a conversation file was sent. It is not itself a training signal. |
| **`agent_suggestion`** | The prototype's review and typo suggestions: the words, the replacement, why, level, status (open, accepted, dismissed, commented). | Per suggestion. | Nothing writes this table in this app (deferred, `docs/assistant.md` §11). In the prototype, accepting one was its own logged change (`decideSuggestion`) that changed the words. |

For scale, `docs/data-contract.md` §5 recorded on 2026-11-03 that the prototype's log held 789 changes, 281 of them
Claude's, all with a `tool_use_id`. For the current counts of a book, run `node scripts/edit-stats.ts <book.db>`.

## 2. What training signals these are

Each shape below is an established one. For each: what a model learns from it, the fewest fields a record needs, and
whether fitz has them now.

### 2.1 Post-editing triplets and automatic post-editing (APE)

The WMT APE shared task trains systems to correct a black-box MT system's output "by learning from human corrections",
from (source, MT output, human post-edit) triplets; in 2018 the post-edits were made by professional translators, and
the training sets were 28,000 triplets (phrase-based MT) and 13,442 (neural MT), with large synthetic corpora beside
them (4.5M and 14.5M triplets) [1]. The same round found the neural subtask much harder — the best systems gained only
0.38 TER — and gave as reasons the higher quality of the drafts and the smaller training set [1]. The 2022 round
(English→Marathi) reports a best gain of 3.49 TER [2]. On literary text at paragraph level, a post-editing model's
output was preferred over plain MT output by experts 69% of the time [3]. Post-edits have also been used as fresh
training data for online learning in a post-editing setting [4].

- **Learns**: to turn a draft into what this translator would have written.
- **Fewest fields**: source, draft, who made the draft (model), post-edit, paragraph, chapter, book.
- **fitz now**: derivable for paragraphs whose translation began as Claude's write and was then changed by the
  translator (`translationOrigin.firstByAgentChangedByTranslator` in §6): the draft is the `params` of Claude's
  `updateSegment`, the post-edit the translator's later one, and the source as it was then is in the same `params`.
  **Missing**: the model that made each draft.

### 2.2 Source → final translation pairs (supervised fine-tuning)

ALMA fine-tunes LLaMA-2 first on monolingual text, then on a small set of human-written parallel data (about 58K pairs
over 10 directions); it reports that more parallel data can make a 7B model worse and that data quality matters more
than quantity [5]. CPO argues that supervised fine-tuning imitates references whose quality is itself limited [6].

- **Learns**: to translate like the final text.
- **Fewest fields**: source, final translation, paragraph, chapter, book, and a sign that the translator stands behind it.
- **fitz now**: yes. `segment.source_text` and `target_text`; `status` `reviewed` / `final` is the translator's sign-off.

### 2.3 Quality estimation and post-editing effort

TER counts the edits needed to change an output into a reference; HTER uses a human-targeted reference, and correlates
better with human judgments than BLEU [7]. The WMT 2020 quality-estimation task derived its word-level OK/BAD tags and
sentence-level HTER from post-edits, with 7K training sentences per language pair [8]. COMET learns to predict quality
from human judgments of three kinds — direct assessment, HTER, and MQM [9]; CometKiwi applies the COMET framework to
quality estimation and was best in the WMT 2022 QE task for almost all language pairs [10]. MQM is error annotation by
professional translators with the whole document in view, and ranked systems differently from crowd workers [11]. The
number of edits may not be an accurate measure of the effort involved, and measuring post-editing time is not simple [12].

- **Learns**: to predict how much a draft will need editing, and where.
- **Fewest fields**: source, draft, post-edit (HTER and word tags are computed from these); optionally error spans with
  categories.
- **fitz now**: HTER is computable for the triplets of §2.1. No error categories on drafts: memo kinds (Meaning, Fact,
  Wording) mark words with an issue, but are not MQM categories and are not tied to a draft. No time.

### 2.4 Preferences: chosen against rejected

RLHF collects rankings of model outputs and fine-tunes with reinforcement learning [13]; it first fits a reward model to
the preferences, and DPO reaches the same objective with a classification loss, without sampling from the model during
fine-tuning and without an explicit reward model [14][15].
A DPO dataset holds `prompt`, `chosen`, `rejected` [15]. For MT, CPO trains models to avoid "adequate but not perfect"
translations, from 22K parallel sentences [6]. Post-edits give preferences directly: the post-edit ranks above the draft
it came from, and the best results came from supervised fine-tuning on post-edits before preference optimisation [16].

- **Learns**: to prefer what the translator chose over what they did not.
- **Fewest fields**: prompt (source and context), chosen, rejected, and what made the preference.
- **fitz now**, by signal:
  - *Draft against final*: derivable, as in §2.1 (chosen = the translator's text, rejected = Claude's draft).
  - *Declined write*: **not in the book** (§1, approval card). A decline is one judgment on one proposal; it makes a pair
    only with an alternative (the text kept, or what the translator wrote later).
  - *Claude's write taken back later* (`undoAgent`): in `ops` as `undone = 1`, until Claude's next change deletes the row.
  - *Claude's draft confirmed unchanged* (`firstByAgent` without a translator change, status `reviewed`/`final`): a weak
    positive, in `ops` and `segment`.

### 2.5 Decisions with their reasons

Rationales used as additional supervision let a 770M model trained on 80% of the data outperform few-shot PaLM 540B [17].
Instruction tuning — fine-tuning on many tasks described in instructions — improves zero-shot performance on unseen
tasks [18]. Tower fine-tunes an LLM on instructions for the tasks of translation workflows, not only translation [19].

- **Learns**: why a reading or a wording was chosen; to flag the same kind of difficulty.
- **Fewest fields**: source (and the translation as it then was), the words in question, the decision, the reason.
- **fitz now**: memos that are Done hold the reason in their text, are anchored to words, and have a kind; since book
  version 7 each keeps the version of the translation it explains (§1). Older memos join only by paragraph and time.

### 2.6 Terminology

A model can be trained to use terminology given with its input, which was more accurate than constrained decoding and as
fast as unconstrained decoding [20]. WMT 2021 ran a shared task on translation with terminologies, English→Korean among
its pairs [21].

- **Learns**: to write the agreed form of each term the source contains.
- **Fewest fields**: source, the terms it contains with their agreed and accepted forms, translation.
- **fitz now**: yes. The glossary and `shared/glossary-rule.ts` give the terms and forms; the glossary as it was at any
  moment can be rebuilt from `ops`.

### 2.7 Document-level context

Raters prefer human translation over MT more strongly when they evaluate whole documents than isolated sentences [22].
Deixis, ellipsis and lexical cohesion need context, and standard metrics do not see gains in consistency [23]. GPT-3.5
translating a literary paragraph at once did better than sentence by sentence across 18 language pairs, but critical
errors such as omissions remained [24]. Expert literary translators preferred human paragraphs over MT 84% of the time [3].

- **Learns**: to keep names, register and reference consistent across paragraphs.
- **Fewest fields**: the paragraph, its chapter and place, the paragraphs before it (source and translation).
- **fitz now**: yes. Paragraphs are the unit already, with `chapter_id` and `idx`.

### 2.8 Edit sequences and process data

Translation process research records "all user activity data" of a session, for objective data on human translation
processes (Translog-II) [25]. Post-editing effort has temporal, technical and cognitive dimensions (Krings, as summarised
by Koponen; Krings's book itself not verified) [12].

- **Learns**: little that the loop above needs; mostly a research instrument.
- **fitz now**: only the edit-session grain of `ops`. No keystrokes or times, and none are proposed here.

## 3. The gaps

### 3.1 Provenance per paragraph

What can be derived now, and how, is in §6. It is sound only where the log joins up, and it says nothing of the model.
To record it explicitly:

- On every agent row of `ops`: the conversation id and the model that made it (`agent_conversation` has only the model
  last chosen).
- A per-paragraph origin is then a query over `ops`, not a stored column: `human` (first words written by the
  translator), `agent_draft` (Claude's words onto an empty translation), `agent_edit` (Claude's change to existing words),
  `before_log` (imported or older than the log). Kept as a query, it cannot fall out of step with the log.
- Merges (`mergeWithNext`) join two translations into one: such paragraphs stay "not derivable" unless the merge also
  logs which part came from which paragraph.

### 3.2 Decline and edit-before-accept

- **Decisions**: a table `agent_decision` beside the book's changes (as `draft` is: never in `ops`, never undone):
  `tool_use_id`, `conversation_id`, `model`, `tool`, `decision` (`allow`, `deny`, `cancelled`; `always` before
  2026-12-26), `before`, `after` (the preview's words), `decided_at`. Writes made without a card have `asked` 0, so they
  can be told from writes looked at one by one.
- **Edit before accept**: the card has no edit. Either keep it so (accept-then-edit is already in `ops`), or add "edit,
  then allow", which logs the proposal and the edited text as one decision. This is a product decision.

### 3.3 Export format

JSON Lines, one file per shape, written only when the translator runs the export. Every record carries:
`schema` (e.g. `"fitz.postedit/1"`), `book` (a random id kept in `meta`, not the title), `chapter_id`, `segment_id`,
`split` (`train` / `dev` / `test`, §3.4), `source`, `context` (the `k` paragraphs before: `[{source, target}]`),
`exported_at`.

| Shape | Further fields |
|---|---|
| `postedit` (§2.1, §2.3) | `draft`, `draft_by` (`{model, conversation_id, tool_use_id, op_id}`), `post_edit`, `post_edit_op_id`, `final_status`, `hter` |
| `pair` (§2.2) | `target`, `status`, `origin` (§3.1) |
| `preference` (§2.4) | `prompt`, `chosen`, `rejected`, `signal` (`post_edit`, `decline`, `undo`), `chosen_by`, `rejected_by` |
| `rationale` (§2.5) | `target`, `anchor` (`{side, start, end, exact}`), `kind` (`meaning`/`fact`/`wording`/null), `done`, `external`, `rationale` |
| `terms` (§2.6) | `target`, `terms` (`[{term, form, aliases, kind}]`), `glossary_op_id` (the log row the glossary is taken as of) |

`hter` is computed at export (TER against the post-edit [7]); `prompt` is the source with its context.

### 3.4 Duplicates and splits

- **Split by book, and within one book by chapter** — never by random paragraph. Neighbouring paragraphs share names,
  terms and phrasing (§2.7), so a random split puts near-copies of the test into training. Leakage between training and
  test data was found in 329 papers across 17 fields [26]; in standard language-modelling datasets, train–test overlap
  affected over 4% of validation sets, and removing near-duplicates reduced memorised output tenfold [27].
- **One record per paragraph and shape**: a paragraph saved ten times gives one `postedit` (the first draft against the
  last text the translator stands behind), not ten near-identical ones.
- **Near-duplicate sources** (repeated epigraphs, headings) are kept once, and never on both sides of a split.

### 3.5 Evaluation

- **Held out**: the chapters not yet translated. A model drafts a held-out chapter; the translator works as usual.
- **Effort in real work**: HTER of each model's draft — Claude's and the local model's — against the text the translator
  made of it [7], paragraph by paragraph.
- **Automatic metrics** on held-out chapters with the translator's final text as reference: COMET [9], and the app's own
  glossary check (`shared/glossary-rule.ts`). Not BLEU alone: relying on it alone led to bad deployment decisions [28].
- **Blind preference by the translator**: two drafts of the same paragraph, order random, models unnamed, the chapter
  around them in view (document context matters [11][22]); record the choice and, if given, a reason.
- A model counts as better only if it wins on the translator's blind preference and does not lose on effort.

### 3.6 How much data

What the literature reports (none of it about one translator's books, so none of it predicts fitz's result):

| Source | Data | Result |
|---|---|---|
| WMT 2018 APE [1] | 28,000 / 13,442 triplets, plus millions synthetic | Large gains on weak drafts; −0.38 TER on good neural drafts |
| WMT 2020 QE [8] | 7K sentences per language pair | Task's training size for HTER and word tags |
| ALMA [5] | ~58K human-written pairs over 10 directions; LoRA rank 16, 0.1% of parameters | More parallel data can hurt a 7B model; quality matters more |
| CPO [6] | 22K parallel sentences | Matched or beat WMT winners and GPT-4 on WMT'21–'23 |
| Moslem et al. [29] | ~20,000 medical segments, Mistral 7B | Zero-shot beat ChatGPT (gpt-3.5-turbo), matched NLLB 3.3B |
| LIMA [30] | 1,000 curated examples (instruction following, not MT) | 65B model rated equal or better than GPT-4 in 43% of cases |
| QLoRA [31] | Small high-quality dataset | Fine-tunes a 65B model on one 48GB GPU; state-of-the-art results |
| LoRA [32] | — | 10,000× fewer trainable parameters, 3× less GPU memory than full fine-tuning of GPT-3, on par in quality |

The MT training sets above run from a few thousand to a few tens of thousands of segments. A book gives as many
records as it has paragraphs (paragraphs are longer than the sentences in those sets); `edit-stats` reports how many a
book has and how many have each signal. Whether one book is enough to measurably help the next one is an open question
that §3.5 is there to answer.

## 4. Rights and consent

- **The source text** belongs to its author or publisher. Authors have the exclusive right of making and authorising
  translations of their works [33].
- **The translation** is protected as an original work, without prejudice to the copyright in the original [33]; who
  holds its rights is set by the publishing contract.
- **Training needs the rights holders' agreement**: for the source, and for the translation as the contract assigns it.
- **Claude's drafts**: fitz runs on the translator's own Claude subscription (`docs/assistant.md`). Anthropic's consumer
  terms list, among what users may not do, developing products or services that compete with Anthropic's services,
  including developing or training AI or machine-learning models; they also assign Anthropic's rights in outputs to the
  user, subject to the terms [34]. The `draft` side of a triplet and the `rejected` side of a preference pair are
  Claude's output; a `pair` record of source and the translator's final text is not. Whether training on Claude's drafts
  is allowed must be settled before any training. The same terms let Anthropic use materials (conversations) for model
  training unless the user opts out in the account settings [34] — worth checking against the publishing contract now,
  whether or not anything is ever trained.
- **On the device**: the data stays in the book on the Mac. An export is written only when the translator runs it, to a
  place they choose. Nothing in this note sends anything anywhere.
- This is not legal advice.

## 5. Staged plan

| # | Stage | What | Status |
|---|---|---|---|
| 0 | Record | Every change with its actor, inverse and Claude's tool call (`ops`); replaced translations; status sign-off; memos, notes, glossary; the approval card; the egress log | **exists** |
| 1 | Provenance | Counted from the log where it joins up (`scripts/edit-stats.ts`, §6) | **exists** (counts only) |
| | | Model and conversation on Claude's rows; `agent_decision`; the version on memos and on replaced translations (§3.1, §3.2; `docs/records.md`) | **exists** (book version 7, 2026-12-22) |
| 2 | Export | JSONL per shape, splits by book and chapter, de-duplication (§3.3, §3.4) | **designed** |
| 3 | Evaluate | Held-out chapters; HTER and COMET; blind preference screen for the translator (§3.5) | **designed** |
| 4 | Fine-tune | LoRA/QLoRA adapter on a small open-weight model, after §4 is settled | **not started** |
| 5 | Use in the app | A local model drafts; the translator's corrections are the next round's data | **not started** (no local model runtime is designed) |

## 6. `scripts/edit-stats.ts`: what it counts

`node scripts/edit-stats.ts <book.db>` opens the book read-only and prints counts as JSON — never a word of the book
(`server/edit-stats.test.ts` builds a small book, works on it as the translator and as Claude, and checks both the counts
and that none of its words is printed). A table or column the book is too old to have is `null`.

| Field | Counts |
|---|---|
| `bookVersion` | `PRAGMA user_version` |
| `paragraphs` | `total`; `translated` (`target_doc IS NOT NULL`, as the app counts); `byStatus` |
| `ops` | `total`; `byActor` and `byName`, each split `standing` / `undone`; `agentWithToolUseId`; `undoFloor`; `atOrBelowUndoFloor` |
| `translationOrigin` | Over paragraphs with words in their translation: `firstByAgent`, of which `firstByAgentChangedByTranslator`; `firstByTranslator`; `beforeLog`; `notDerivable`. The four add up to `paragraphs` |
| `segmentVersions` | `rows`, `paragraphs` |
| `notes` | For `author` and `translator`: `total`, `placed` (in the translation), `unplaced`, `translated` (has Korean text) |
| `memos` | Memos that answer none: `total`, `byKind` (`meaning`, `fact`, `wording`, `none`), `done`/`todo`, `external`/`internal`; `replies` (the prototype's) apart |
| `glossary` | `total`, `decided`, `undecided` |
| `suggestions` | `total`, `byStatus` |

**`undone` is not every change ever taken back**: a writer's undone rows are deleted by its next change (§1). The
counts are what the log holds now.

**How `translationOrigin` is derived.** For each paragraph, its standing rows of `ops` (not undone), in id order. Undo
and redo refuse to step over a later standing change to the same thing (`server/commands.ts`), so in that order they are
the changes as they stand.

- A change counts if it changed the words: `updateSegment` whose translation text (`docText`) before and after differ.
  Changes of status only, notes, memos, glossary, comments, splits and inserts leave the words as they were and are
  passed over (in the prototype's log too, checked against its `server/commands.mjs`).
- The log must join up: each change starts from the words the one before it left, and the last leaves the words the
  paragraph has now. Otherwise something not in the log changed them.
- The words now there began with the **last** change that wrote words onto an empty translation; its actor is the first
  writer. "Changed by the translator" means a later change to the words by the translator; a status change alone is not.
- **`beforeLog`**: no change in the log ever wrote words onto an empty translation — the words came with the import, or
  from before the log.
- **`notDerivable`**: a merge (`mergeWithNext` joins two translations), any command not known to leave the words as they
  were (among them the prototype's `decideSuggestion` and `decideChallenge`, which changed words under their own name), an
  `updateSegment` that does not name its translation, or a log that does not join up.

What it **cannot** derive soundly: who wrote merged paragraphs; who wrote words from before the log; which model wrote
Claude's words; anything about writes the translator declined.

## 7. Sources

1. Chatterjee, Negri, Rubino, Turchi. *Findings of the WMT 2018 Shared Task on Automatic Post-Editing.* WMT 2018. https://aclanthology.org/W18-6452/ (PDF read: §1–2.1, Tables 1–2)
2. Bhattacharyya, Chatterjee, Freitag, Kanojia, Negri, Turchi. *Findings of the WMT 2022 Shared Task on Automatic Post-Editing.* WMT 2022. https://aclanthology.org/2022.wmt-1.5/
3. Thai, Karpinska, Krishna, Ray, Inghilleri, Wieting, Iyyer. *Exploring Document-Level Literary Machine Translation with Parallel Paragraphs from World Literature.* EMNLP 2022. https://aclanthology.org/2022.emnlp-main.672/
4. Peris, Cebrián, Casacuberta. *Online Learning for Neural Machine Translation Post-editing.* arXiv 2017. https://arxiv.org/abs/1706.03196
5. Xu, Kim, Sharaf, Awadalla. *A Paradigm Shift in Machine Translation: Boosting Translation Performance of Large Language Models* (ALMA). ICLR 2024. https://arxiv.org/abs/2309.11674 (data sizes and LoRA settings from the full text: https://arxiv.org/html/2309.11674)
6. Xu et al. *Contrastive Preference Optimization: Pushing the Boundaries of LLM Performance in Machine Translation.* ICML 2024. https://arxiv.org/abs/2401.08417
7. Snover, Dorr, Schwartz, Micciulla, Makhoul. *A Study of Translation Edit Rate with Targeted Human Annotation.* AMTA 2006. https://aclanthology.org/2006.amta-papers.25/
8. WMT20 Shared Task: Quality Estimation (task description). https://www.statmt.org/wmt20/quality-estimation-task.html
9. Rei, Stewart, Farinha, Lavie. *COMET: A Neural Framework for MT Evaluation.* EMNLP 2020. https://aclanthology.org/2020.emnlp-main.213/
10. Rei et al. *CometKiwi: IST-Unbabel 2022 Submission for the Quality Estimation Shared Task.* WMT 2022. https://aclanthology.org/2022.wmt-1.60/
11. Freitag, Foster, Grangier, Ratnakar, Tan, Macherey. *Experts, Errors, and Context: A Large-Scale Study of Human Evaluation for Machine Translation.* TACL 2021. https://aclanthology.org/2021.tacl-1.87/
12. Koponen. *Is machine translation post-editing worth the effort? A survey of research into post-editing and effort.* JoSTrans 25, 2016. https://www.jostrans.org/article/view/7730 (full text: https://www.jostrans.org/article/download/7730/7328?inline=1). Krings (2001) is cited from this survey; not verified.
13. Ouyang et al. *Training language models to follow instructions with human feedback.* 2022. https://arxiv.org/abs/2203.02155
14. Rafailov, Sharma, Mitchell, Ermon, Manning, Finn. *Direct Preference Optimization: Your Language Model is Secretly a Reward Model.* 2023. https://arxiv.org/abs/2305.18290
15. Hugging Face TRL documentation, *DPO Trainer* (expected dataset format). https://huggingface.co/docs/trl/main/en/dpo_trainer
16. Berger, Exel, Huck, Riezler. *Post-edits Are Preferences Too.* WMT 2024. https://aclanthology.org/2024.wmt-1.122/
17. Hsieh et al. *Distilling Step-by-Step! Outperforming Larger Language Models with Less Training Data and Smaller Model Sizes.* Findings of ACL 2023. https://arxiv.org/abs/2305.02301
18. Wei et al. *Finetuned Language Models Are Zero-Shot Learners* (FLAN). 2021. https://arxiv.org/abs/2109.01652
19. Alves et al. *Tower: An Open Multilingual Large Language Model for Translation-Related Tasks.* 2024. https://arxiv.org/abs/2402.17733 (the list of tasks in its instruction data not verified: the abstract does not give it)
20. Dinu, Mathur, Federico, Al-Onaizan. *Training Neural Machine Translation to Apply Terminology Constraints.* ACL 2019. https://aclanthology.org/P19-1294/
21. Alam et al. *Findings of the WMT Shared Task on Machine Translation Using Terminologies.* WMT 2021. https://aclanthology.org/2021.wmt-1.69/
22. Läubli, Sennrich, Volk. *Has Machine Translation Achieved Human Parity? A Case for Document-level Evaluation.* EMNLP 2018. https://aclanthology.org/D18-1512/
23. Voita, Sennrich, Titov. *When a Good Translation is Wrong in Context: Context-Aware Machine Translation Improves on Deixis, Ellipsis, and Lexical Cohesion.* ACL 2019. https://aclanthology.org/P19-1116/
24. Karpinska, Iyyer. *Large Language Models Effectively Leverage Document-level Context for Literary Translation, but Critical Errors Persist.* WMT 2023. https://aclanthology.org/2023.wmt-1.41/
25. Carl. *Translog-II: a Program for Recording User Activity Data for Empirical Reading and Writing Research.* LREC 2012. https://aclanthology.org/L12-1352/
26. Kapoor, Narayanan. *Leakage and the Reproducibility Crisis in ML-based Science.* 2022. https://arxiv.org/abs/2207.07048
27. Lee et al. *Deduplicating Training Data Makes Language Models Better.* ACL 2022. https://arxiv.org/abs/2107.06499
28. Kocmi et al. *To Ship or Not to Ship: An Extensive Evaluation of Automatic Metrics for Machine Translation.* WMT 2021. https://aclanthology.org/2021.wmt-1.57/
29. Moslem, Haque, Way. *Fine-tuning Large Language Models for Adaptive Machine Translation.* 2023. https://arxiv.org/abs/2312.12740
30. Zhou et al. *LIMA: Less Is More for Alignment.* 2023. https://arxiv.org/abs/2305.11206
31. Dettmers, Pagnoni, Holtzman, Zettlemoyer. *QLoRA: Efficient Finetuning of Quantized LLMs.* 2023. https://arxiv.org/abs/2305.14314
32. Hu et al. *LoRA: Low-Rank Adaptation of Large Language Models.* 2021. https://arxiv.org/abs/2106.09685
33. *Berne Convention for the Protection of Literary and Artistic Works*, Articles 2(3) and 8. WIPO Lex. https://www.wipo.int/wipolex/en/text/283698
34. Anthropic, *Consumer Terms of Service* (§3, the uses not allowed; §4, outputs and the use of materials). https://www.anthropic.com/legal/consumer-terms — the page was served in Korean, effective 8 October 2025; the English wording is my translation of it.
