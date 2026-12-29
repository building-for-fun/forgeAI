# Changelog

Forge uses versioned, tag-based releases. Each version describes what changed,
why it matters, how to try it, and the limitations that remain. Changes under
**Unreleased** are in development, not yet promised as a release.

## [Unreleased]

### Added

- **Desktop permission modes and file-change review.** Each chat starts Read-only. Edit mode streams the existing prepared file-change preview and waits for a one-time Approve/Reject response; Auto enables ordinary file edits only in already-trusted projects and falls back to review otherwise. Explicit deny/ask rules remain enforced, Edit ignores prior allow/grants, and Chat only still offers no tools. The native bridge validates the pending approval ID, uses framed stdin for decisions, and fails closed on timeout, disconnect or malformed input. Only file creation and editing tools are added; shell/Git writes and automatic post-edit command verification are not enabled. Existing hooks and MCP startup remain subject to runtime configuration. Desktop offline checks passed 18/18 plus focused approval transport and permission policy checks. Native interactive validation and full root suite remain pending.

- **Forge Desktop development preview.** Separate cross-platform Tauri 2 application with a native folder picker, general/coding chat, streaming replies, model override, cancellable read-tool turns, in-window session resume, and live evidence/context/usage inspector. Uses the existing Forge CLI and configuration via a narrow native IPC bridge; no Electron, new model dependencies, CLI npm changes, shell or write tools. Experimental context policies stay opt-in. Run from the repo with `cd desktop && npm install && npm run dev` after root `npm ci` and platform prerequisites. Native builds and distribution remain pending; see [desktop distribution roadmap](docs/desktop-distribution.md).

- **Readable desktop conversations.** Forge replies now render an offline Markdown subset with headings, lists, tables, emphasis, quotes, inline and fenced code, lightweight syntax coloring and copy buttons. Streaming unfinished fences remain readable, completed messages are reused instead of rebuilt, and scrolling up is respected. No new dependencies, HTML parsing, active links, remote images or permission grants. Copy uses the webview clipboard when available; manual selection remains a fallback. Offline desktop checks passed 14/14, including inert HTML/URL syntax and incomplete fences. Full Markdown support and native clipboard verification are pending. Try a Markdown-heavy prompt from the Desktop preview. Maintainer confirmed the native macOS window launches; previous desktop CI completed successfully.

- **Desktop model picker and latency visibility.** Selecting a workspace discovers installed models from the configured model server and explicitly configured hosted model names; refresh after downloads. Default selection respects existing settings. No provider credentials are returned to the UI or automatic hosted-provider catalog requests made. Chat only restricts a turn to zero offered tools and one model iteration for self-contained questions, preserving workspace/session context and runtime startup; full workspace investigation remains available. Live elapsed, model-call and first-chunk timing show where a response is waiting. Desktop offline tests passed 17/17. No claim of faster inference; live latency comparison and native discovery pending.

### Fixed

- **Native review for requested desktop edits.** In Edit · ask, the model is told to submit the proposed file operation to the actual per-write approval dialog rather than ask the user to type a conversational yes after reading a file. For a clear edit request with successful read evidence, a generic chat confirmation can trigger one corrective retry if no write was attempted and no tool failed. Preview-only and explicit no-edit instructions are excluded from this retry. Prior approvals do not grant future writes. No registry authorization changes; focused permission-context assertions passed, and the mocked resumed-session test now rejects then approves a second edit after an earlier creation approval. Full CI and live native review of this follow-up remain pending.

- **Desktop permission CI compatibility.** Keep permission trace metadata typed to the supported mode union and provide a complete typed test tool in the approval-policy fixture. This fixes TypeScript compilation errors reported by Forge CI without relaxing permission assertions or bypassing the checks. The corrected commit passed typecheck, all 82 offline tests, package validation and installed-CLI smoke tests.

- **Desktop permission changes in resumed conversations.** A maintainer's same-chat reproduction showed the allowlist growing from four reads to seven file tools, but the model still repeated its earlier read-only refusal without calling a tool. Scoped SDK turns now supply current and previous permission modes next to the active request, with the actual tools offered for that model call. Repeated identical, tool-free read-only refusals are excluded from the model's working history while the original conversation and all tool evidence remain saved. A clear file-edit request that still receives a stale capability refusal triggers at most one corrective retry, never after a real tool call or approval rejection. Streaming replaces the rejected draft, and the context inspector shows the current runtime mode. No authorization changes: Edit still requests review and deny rules win. Desktop offline checks passed 21/21 and the focused permission-context test passed. A mocked resumed-session approval regression was added; full root suite, live model and native approval validation remain pending.

- **Desktop workspace trust and edit-mode clarity.** The sidebar now reads and manages Forge's existing project trust state, displays the actual Git root, and requires explicit confirmation to trust or revoke. Auto is disabled until trust is confirmed; Edit still supports one-time approvals on untrusted workspaces. A narrowly scoped native helper checks that the resolved root and trust store have not changed before modifying trust. Revoking trust clears saved grants. Every desktop turn now tells the model the actual permission mode, including after a mode switch, and the inspector distinguishes tools offered from tools actually called. This addresses the observed zero-tool refusal in Edit mode. Offline desktop checks passed 20/20 (including stale trust scope and offered-tool telemetry); live model behavior, actual trust-store integration and native confirmation still need verification.

- **Desktop chat-only response contract and document routing.** The explicit empty tool allowlist now selects a direct answer even with experimental planning off, avoiding the one-iteration agent wrap-up instruction that asked the model to summarize work instead of returning the requested table or code. Ordinary general answers no longer request an unsolicited completion report. The opt-in router also recognizes explicit read-and-explain requests, two-document comparisons with a focused question, and bounded project questions followed by recognized formatting/evidence instructions. Read permissions are unchanged; discovery is not exhaustive. Explicit comparison tables keep their requested format and source references, without the bullet-only citation audit (table citation auditing remains pending). Citation verification is structural only. No inference-speed improvement is claimed. Maintainer desktop screenshots exposed the problem across six consecutive turns; fresh-chat and repeat-model validation remain pending.

- **Desktop development startup and event readiness.** `npm run dev` now runs a prerequisite doctor first; use `npm run doctor` in desktop/ to check Node 22+, installed source dependencies, Rust tools and macOS command line tools. It reports remediation without installing anything, and does not certify all native libraries. The UI also refuses submissions until its event subscription is attached and avoids a stale stop message after a completed turn. These are development-preview improvements; release acceptance explicitly requires bundled runtime and no manual language toolchain installation. Initial native CI compiled/tested on Windows and Linux; macOS job was cancelled before build steps, so native macOS launch is still pending.

## [0.7.0] — Agent Intelligence (experimental)

This release improves how Forge routes general-purpose tasks, selects evidence,
and responds to stalled tool calls on local models. Coding remains the default
profile, and the new runtime policies are opt-in. No new model dependencies or
permission grants.

### Validation highlights

- Maintainer typecheck and offline tests: 77/77 passed on the previous regression commit; PR CI also passed after tightening the checks.
- Representative regression: 1/6 → 6/6 under the original judge; one observed comparison consumed 7 rather than 14 model calls, 10,731 rather than 18,212 prompt tokens, and 304.9 rather than 432.8 seconds. These are single runs on forge-fast with evolving documentation, not a general performance guarantee.
- Manual review found two clear conditional-claim errors despite checked references. Revised targeted sandbox/release checks passed 2/2 (26.0s and 61.2s; seven valid references, zero invalid or uncited lines). This is not a fresh full-suite run under the revised judge or semantic entailment validation.

### Try it

```sh
FORGE_TASK_PLANNING=1 FORGE_CITATION_VERIFY=1 FORGE_DISCOVERY_EXPAND=1 FORGE_TOOL_RECOVERY=1 \
forge --profile general -p "How does Forge enforce command permissions?" --trace-context --output-format json
```

### Fixed

- **General-agent validation regressions.** First representative live run passed 1/6; three named-source prompts missed the intended route, one discovery scan missed the needed document, and one response failed citation formatting. Opt-in task planning recognizes additional explicit named-source questions and focused comparisons. Opt-in discovery expansion now requires 60% distinct-term coverage (at least two when possible) before stopping early. Offline real-document replay checks selection and routing; strict citation checks remain unchanged. Use `--show-answers` with general eval JSON for diagnostics. Maintainer rerun passed 77/77 offline and 6/6 under the prior judge (304.9s vs 432.8s; seven vs fourteen model calls). Manual review found remaining conditional sandbox and release-trigger mistakes despite valid references; stricter task-specific checks and captured negative fixtures added. Targeted revalidation subsequently passed both revised cases (2/2); the earlier full-suite result remains a prior-judge result.

### Added

- **Representative end-to-end agent validation.** Run `npm run eval -- --suite general-validation` for six cases covering real Forge permission, sandbox, release and headless documentation plus event-plan comparison and an absent-identifier search. Isolated read-only fixtures, snapshot digests, existing model/tool metrics and stricter citation checks when enabled. The original seven-task general suite is unchanged. These are inspected regression cases with approximate fact checks, not unseen validation; the live results and remaining semantic limitations are documented in `docs/agent-intelligence.md`.

- **Experimental read-tool recovery.** Opt in with `FORGE_TOOL_RECOVERY=1` for ordinary general build turns. After two consecutive entirely failed/empty built-in read batches, withdraw tools and request an honest answer from available evidence within the existing turn budget. Canonicalize JSON spelling for repeat detection on four built-in read tools, not execution. Trace stalled batches and blocked/failed reads. No additional model calls, default changes, writes, or permission grants. Mock-provider and pure policy tests added. Maintainer reported 2/2 offline tests and a live missing-identifier search that ended normally after one empty result and two model calls; forced wrap-up did not trigger.

- **Experimental discovery expansion.** `FORGE_DISCOVERY_EXPAND=1` allows one additional bounded scan (eight initial reads, up to 24 total) when more listed documents remain and initial lexical coverage is weak. Trace the reason, coverage, additional reads and unread candidates. Existing permissions and per-file/selection budgets remain unchanged. In an inspected nine-document replay of the maintainer's failure, the expanded scan selected safety.md; maintainer live revalidation inspected 20 documents and selected safety.md plus user-guide/usage.md with four structurally valid citations.

- **Experimental selected-evidence citation audit.** Opt in with `FORGE_CITATION_VERIFY=1` for named-source and project questions. Requests per-bullet citations or explicit abstention, then audits reference paths and bounds against actual retained successful read evidence. Reports incomplete citations, checked references or abstention-only via SDK, CLI JSON and stream events. No additional model calls or retries; no semantic entailment claim or default changes. Existing checklist verification remains separate. First live run passed the task judge 7/7 but both answerable audited tasks had incomplete citation reports; one abstention-only case. After numeric citation parsing and opt-in discovery expansion, a live rerun passed 7/7, both answerable citation audits checked, one abstention-only.

- **Experimental direct-answer task planning.** Opt in with `FORGE_TASK_PLANNING=1` in general build mode. A conservative zero-extra-model-call policy removes model tools for standalone calculations and explicit single-line no-tools requests, records the route and reason in the context trace, and retains existing routes for ambiguous tasks, approved plans and attachments. No new dependencies or changes to default behavior. Maintainer live comparison passed 7/7; direct-answer prompt tokens 903 → 417 (53.8% reduction), one model call, zero tools. Latency varied across runs. See [agent intelligence](docs/agent-intelligence.md).

- **General-agent end-to-end baseline.** Extend the existing evaluation runner with `--suite general` (seven read-only synthetic workspace tasks), `--list`, and a configurable per-task timeout. Validate expected fact/citation checks, unsupported-detail abstention, checklist verification, missing-tool behavior, direct answers without unnecessary tools, and unchanged workspace contents. Collect per-run tool counts, observed routes, model calls, token use and elapsed time from headless JSON. Read-only allowlist, no auto-approval, no trusted fixture grants; isolated temporary Forge home. Existing coding suite remains the default. Checks are deterministic proxies, not semantic entailment judgments. Offline checker and mock runner tested; maintainer live baseline 7/7 on forge-fast, six model calls, no failed tools or truncated responses. See [agent intelligence](docs/agent-intelligence.md).

### Fixed

- Citation parsing accepts numeric ranges such as `[docs/headless.md:35-40]` as well as L-prefixed ranges. Unknown paths, omitted passages and invalid bounds still fail; the verifier does not infer factual correctness.

- Correct TypeScript control-flow narrowing in two direct-route mock test assertions (CI typecheck failure).

- **Parallel writers:** serialize Git worktree setup against one captured base commit, then retain bounded parallel agent execution and sequential merges. Improve the offline worktree test's failure details. This addresses a possible Git metadata contention failure observed in CI; the original job did not include the underlying Git error.

## [0.6.0] — Adaptive Context Engine (experimental)

This release adds opt-in adaptive retrieval and evidence diagnostics. Default
retrieval behavior is unchanged: the fresh 25-case validation did not establish
a consistent quality improvement across modes. The earlier 19/22 result is a
regression result, not a general model-accuracy claim.

### Added

- **Fresh post-freeze retrieval validation.** `npm run eval:retrieval:validation` compares lexical, adaptive, guarded fusion and guarded recovery on a new 25-case synthetic gallery workspace, including six hard negatives, two unrelated queries and a denied read. No retriever settings, thresholds or default behavior changed. The offline lexical baseline is 14/25 strict passes with five false-positive queries; the user-reported live Nomic validation at 0.40 found adaptive, fusion and recovery each at 15/25 strict passes. Recovery regained three answerable cases versus fusion but introduced three false positives; passage recall was 59.375% versus 43.75% for fusion and 87.5% for adaptive. Defaults remain unchanged; no corpus-specific retuning. See [retrieval validation](docs/retrieval-validation.md).

- **Experimental evidence recovery.** Opt in with `FORGE_EVIDENCE_RECOVERY=1` alongside grounded semantic retrieval and guarded fusion. Weak lexical hits with one recognized concept and an independent literal anchor in the same masked passage may enter the existing embedding gate; temporal vocabulary is scoped to this recovery route. Coordinated shared requirements can be split when decomposition is enabled. The cosine cutoff, scan and embedding budgets, permission checks and defaults remain unchanged. In mock-vector regression, guarded fusion improved from 16/22 to 19/22 strict passes with zero false-positive queries; user-reported live Nomic scores confirmed the 19/22 result at 0.40 (no false positives, 80% passage recall, 100% negative abstention, zero embedding failures, four embedded chunks). Fresh-corpus validation did not reproduce the improvement in strict pass count; see the validation results above. The fusion benchmark compares all three modes when recovery is enabled.

- **Opt-in evidence coverage diagnostics.** `FORGE_EVIDENCE_ASSESSMENT=1` compares lexical candidates and selected excerpts, per query or facet, exposing exact-term gaps, concept coverage and best-passage versus union coverage. It makes no retrieval or synthesis decisions and performs no extra reads, embedding or chat calls. See [adaptive retrieval](docs/query-decomposition.md). The reported Nomic 0.40 guarded-fusion comparison removed all three false positives (negative abstention 50% → 100%) but lost three valid matches (passage recall 80% → 66.7%); both modes passed 16/22. Fusion remains opt-in.

- **Experimental guarded source-level rank fusion.** With
  `FORGE_RETRIEVAL_FUSION=1` plus grounded semantic retrieval, weak multi-term
  lexical matches receive a bounded semantic pass; only accepted semantic
  sources are reranked using both ranks (RRF k=60). Weak unsupported evidence
  is withheld, which may increase false negatives. Strong lexical matches,
  permissions, scan limits, excerpt budgets and defaults are unchanged.
  Compare both modes using `node --import tsx src/eval/retrieval-fusion.ts`.
  Eight targeted offline tests passed (including mock embeddings); live
  fusion comparison reported below and in the adaptive retrieval documentation. The user-reported calibration at 0.25–0.40
  passed 4/4 focused and 16/22 holdout cases with three holdout false positives;
  0.45 remains the default. See [adaptive retrieval](docs/query-decomposition.md).

- **Adaptive query decomposition (experimental).** Enable
  `FORGE_QUERY_DECOMPOSITION=1` to independently rank two explicit facets of
  a supported project-documentation question and assemble their evidence.
  The same permission-checked candidate scan is reused; there are no extra
  file reads or chat calls for decomposed questions. Embedding requests
  occur only for eligible lexical misses when explicitly enabled.
  The combined excerpt budget is bounded by one normal source budget.
  Context traces expose each facet, selected source, line ranges, scores,
  and missing evidence. Unsupported questions retain the existing route;
  semantic fallback is applied independently on missing facets when enabled.
  See [query decomposition](docs/query-decomposition.md).
- **Adaptive retrieval evaluation.** The unchanged 22-case synthetic
  holdout compares lexical and opt-in adaptive retrieval. Offline,
  decomposition alone improved strict passes from 13 to 14 and multi-source
  passes from 2/3 to 3/3; false positives remained 3 and denied reads remained
  blocked. These are retrieval-only fixture results, not answer-quality or
  live-model measurements.
- **Bounded per-facet semantic fallback.** With both
  `FORGE_QUERY_DECOMPOSITION=1` and `FORGE_SEMANTIC=1`, a lexical miss on
  one facet no longer prevents that facet from using local embeddings just
  because another facet has lexical evidence. The two facets share one
  configured embedding timeout and a 64-document-chunk cap; the existing
  grounding and cache options remain available. Traces identify the
  retrieval method and semantic outcome per facet. Focused offline mock
  tests confirm mixed lexical/semantic selection, two misses, cap enforcement,
  same-file merging and failure handling. Frozen holdout metrics are unchanged
  in lexical-only mode; a local Nomic run now reports 16/22 strict holdout passes (15/22 in
  the earlier grounded-semantic-only run), with 3/3 multi-source passes and
  3 false-positive queries unchanged. The focused corpus remains 2/4 passed,
  but passage recall improved from 25% to 50%; the mutation/journal facet still
  returned no-match. See the documented run for settings and limitations.
  The separate focused benchmark
  (`node --import tsx src/eval/retrieval-adaptive.ts`, with semantic settings
  enabled) exercises mixed and two-miss facets without changing the holdout.
  Its text output now exposes per-facet similarity, cutoff, candidate counts
  and top source to help distinguish threshold and excerpt-budget misses.
  The observed ledger score (0.400286) was below the 0.45 cutoff despite
  correct concept grounding. Added a bounded, non-persistent adaptive
  cutoff sweep over both focused and holdout corpora; the default is unchanged.


### Documentation

- Slimmed the project README into a quick-start landing page and introduced
  a dedicated documentation index in `docs/user-guide/` with installation, usage, configuration and
  integration guides. Existing technical documentation and URLs are retained.
  The Markdown structure is intended to support a future documentation site
  without adding a framework, build step or runtime dependency today.

## [0.5.0] — Semantic Intelligence (experimental)

Forge can now complement its local lexical context engine with an optional
embedding model, allowing it to recover some vocabulary-mismatch queries
without changing the chat model. This milestone adds explainability, a
conservative concept-grounding gate, persistent document vector reuse, and
separate quality benchmarks. The default BM25-only workflow is unchanged.

### Added

- **Optional local semantic retrieval (experimental).** `FORGE_SEMANTIC=1`
  enables a cosine-similarity fallback for project-documentation questions
  when BM25 finds no usable excerpts. This can recover vocabulary mismatches
  without changing the chat model. Strong lexical results never trigger the
  embedding model. Pull a supported local Ollama model (default `all-minilm`)
  first. See [semantic retrieval](docs/semantic-retrieval.md).
- **Semantic evaluation mode.** Run `FORGE_SEMANTIC=1 npm run eval:retrieval`
  to compare measured retrieval metrics against the frozen v0.4.0 baseline.
  Traces distinguish skipped, matched, low-similarity and failed fallback.

- **Semantic score diagnostics.** The context trace and JSON evaluation
  now report the best observed score and up to five ranked candidate line
  ranges, including scores below the cutoff. The console benchmark shows
  the best score and source. No candidate text or vectors are added to traces.

- **Model-aware embedding inputs.** Nomic and EmbeddingGemma receive their
  documented query and document retrieval prompts; MiniLM retains plain text.
  This makes comparisons use the appropriate input format rather than
  treating all models as interchangeable.

- **Threshold calibration benchmark.** Run
  `FORGE_SEMANTIC=1 npm run eval:retrieval:calibrate` to replay the frozen
  fixtures across a fixed cutoff grid, reusing validated embedding batches
  in a bounded in-memory cache. Reports passage recall, abstention, missed
  cases, false positives and all-pass cutoffs. Nothing is persisted and no
  default threshold is selected automatically.

- **Experimental concept-grounded semantic fallback.** Set
  `FORGE_SEMANTIC_GROUNDING=1` alongside `FORGE_SEMANTIC=1`. A small,
  explicit English software vocabulary maps spelling and terminology variants
  to independent concepts. On lexical misses, require at least two recognized
  query concepts and support for every recognized concept in the same masked
  passage before embedding it. Cosine ranking and cutoff still apply.
  Context traces report the required concepts and eligible/rejected chunks.

- **Optional persistent document embedding cache.** Set
  `FORGE_EMBED_CACHE=1` with semantic retrieval enabled. A project-local
  namespace in a private SQLite cache reuses validated document vectors
  across requests, keyed by the installed Ollama model digest and exact
  formatted document input. Queries are always embedded fresh. Traces
  expose cache mode, hits, misses, stores and failed stores.

- **Separate retrieval evaluation corpus.** Run `npm run eval:retrieval:holdout`
  with optional semantic settings to compare against a frozen 22-case
  synthetic project corpus. Measures direct and paraphrased questions,
  multiple-source questions, hard negatives, unrelated queries and read
  denial. Adds source precision, strict pass rate and false-positive counts
  without changing the original development benchmark.

### Try it

With Ollama running locally and the selected embedding model installed:

```bash
ollama pull nomic-embed-text
FORGE_SEMANTIC=1 FORGE_SEMANTIC_GROUNDING=1 FORGE_EMBED_MODEL=nomic-embed-text npm run eval:retrieval
FORGE_SEMANTIC=1 FORGE_SEMANTIC_GROUNDING=1 FORGE_EMBED_MODEL=nomic-embed-text npm run eval:retrieval:holdout
```

The npm evaluation scripts are for a source checkout. To try a live project
question with the installed CLI, use the same environment flags with
`forge --profile general -p "How does this project handle command permissions?" --trace-context --output-format json`.
Optional `FORGE_EMBED_CACHE=1` enables persistent document vectors.

### Measured independent-corpus results (Nomic, grounded mode)

| Metric | BM25 | Grounded semantic |
| --- | ---: | ---: |
| Cases passed / strict passed | 13/22 | 15/22 |
| Paraphrase | 1/6 | 3/6 |
| Top-1 accuracy / MRR | 66.7% / 0.667 | 80% / 0.800 |
| Recall@3 / passage recall | 63.3% | 76.7% |
| Macro source precision | 66.7% | 80% |
| Negative abstention | 3/6 | 3/6 |
| False-positive queries | 3 | 3 |
| Denied reads correct | 1/1 | 1/1 |
| Fresh document chunks embedded | 0 | 2 |

The semantic run recovered two paraphrases, with zero embedding failures
and no extra unrelated source paths on answerable questions. Three
paraphrases still lacked concept support; a multi-source question missed
a source, and three partial lexical matches were false positives. Because
lexical hits bypass semantic fallback, those failures require improved
query coverage and evidence qualification, not a lower cosine threshold.
These are separately authored synthetic fixtures, not production accuracy.

### Safety and limitations

- Embeddings are off by default, disabled when redaction is off, and requested
  only from a trusted loopback Ollama server. No hosted chat credentials,
  redirects or automatic downloads. Vector persistence is separately opt-in.
  Rejected reads still
  abort discovery before embeddings are requested.
- Fallback samples up to 64 chunks in batches of eight, with a shared request
  deadline and a provisional cosine threshold. This is not hybrid fusion:
  existing lexical hits are kept unchanged. Large scans can miss later passages,
  and the threshold can cause false positives or false negatives.
- Offline tests with synthetic vectors confirm fallback selection, source
  line ranges, masking, read denial, request bounds and graceful failure.
  The first real semantic benchmark replay on user hardware processed all 26 fixture
  chunks for each lexical miss but still missed the audit passage at the
  0.45 threshold. Baseline remained 12/13, with both negative cases correct.
  MiniLM score diagnostics ranked the context passage first (0.312878) and
  the audit passage second (0.268168); the unrelated negative peaked at
  0.198342. The 0.35 threshold still yielded 12/13. No default threshold or
  ranking policy was changed; alternative models need live evaluation.
- The Nomic replay at 0.45 recovered the audit passage (100% recall@3 and
  passage recall), but retained the wrong top document and admitted an
  unrelated negative (50% abstention, 12/13 passed). The audit score
  0.530189 was below the negative's best score 0.534258, so a single absolute
  cutoff cannot both accept that passage and reject that negative under
  the observed scores. Calibration does not change production ranking.
- Live cutoff sweeps for Nomic and EmbeddingGemma found no all-pass cutoff
  across 37 values each. Both reused 364 requests after six actual embedding
  requests per sweep. Grounding is an optional, conservative domain heuristic,
  not a general semantic entailment check. Mock-vector tests pass the 13-case
  corpus and independent concept examples; the separately authored 22-case
  live benchmark is reported above.
- Live grounded Nomic replay passed all 13 development fixtures: 100% top-1,
  recall@3, passage recall and abstention. The audit query embedded 1 of 26
  chunks (25 rejected); the unrelated query embedded none. This validates
  the development fixture, not general retrieval accuracy.
- The persistent cache is bounded to 256 document vectors of at most 4096
  dimensions each. Vectors and content hashes may expose information about
  documents; they are not encrypted. Permission-aware reads and redaction
  still run before cached vectors can be consulted; a missing digest or
  unavailable database falls back to live embeddings. Query vectors are never
  cached. Calibration intentionally does not use the persistent cache.
- Cold live document cache replay passed 13/13 and recorded one miss and
  one stored vector; warm live replay remains to be confirmed. The new
  independent synthetic corpus results are reported above. Warm reuse was
  validated in offline tests, not yet confirmed on the live Ollama replay.
  No ranking thresholds were changed.

## [0.4.0] — Local knowledge engine

Forge adds a reusable local knowledge layer on top of its context engine.
This milestone reuses lexical statistics between requests and compares evidence
across documents, without a separate database service or an embedding model.

### Added

- **Persistent lexical index (experimental).** Opt in with `FORGE_INDEX=1` to
  store hashed token identities, term frequencies, heading token hashes and
  chunk metadata in a per-working-directory SQLite database. No raw excerpts,
  filenames or raw queries are stored in this index.
- **Incremental index reuse.** Content and chunk-budget fingerprints allow
  reuse across queries and CLI processes. Modified candidate content is
  indexed again; unchanged candidates reuse previously derived statistics.
- **Index observability.** Context traces expose index mode, hits, misses,
  successful stores and skipped stores, making cold and warm runs visible.
- **Cross-document BM25 ranking.** Shared chunk frequencies and average chunk
  length across the authorized candidate corpus make lexical scores comparable
  within a scan. Term coverage remains the primary relevance guard; filename
  priority breaks ties rather than overriding stronger content scores.
  The trace reports the ranking method and document/chunk counts.
- **Offline retrieval evaluation.** Run `npm run eval:retrieval` (or append
  `-- --json`) to score the production document-discovery path against a
  frozen, labeled 13-case fixture corpus. Reports top-1 hit rate, recall@3,
  reciprocal rank, passage coverage and abstention accuracy, with per-case
  misses. No LLM, embeddings, network or SQLite service is required.
  The offline test runner checks baseline regressions.

- **Version-specific GitHub release notes.** The release workflow extracts the
  exact package version's changelog section, validates that it exists and
  publishes those notes alongside the release artifact. Future and historical
  sections are excluded. Missing, duplicate or empty notes fail validation.

### Security and resilience

- Candidates still pass permission-aware reads, redaction and byte limits on
  every request. Deleted or denied documents cannot supply cached excerpts.
- Indexing is disabled when redaction is off. Missing SQLite support,
  inaccessible or corrupt databases fall back to the ordinary ranker.
- A working-directory cache keeps up to 64 entries, each with a 1 MiB
  serialized payload cap. These are logical limits, not SQLite disk-allocation
  guarantees.

### Try it

```bash
FORGE_INDEX=1 forge --profile general -p "How does Forge enforce command permissions?" --trace-context --output-format json
```

Run twice with the same documents and context budget. Look for
`discovery.index.hits` and `discovery.ranking.method` in `context_trace`.

### Validation and limitations

- In a live local replay of seven Forge documents, the first run stored seven
  indexes and the second reused all seven. An offline shared-corpus replay
  selected the safety documentation with identical scores on cold, warm and
  cache-disabled runs. These are observed tests, not general performance
  guarantees.
- Each query still reads bounded authorized candidates. The index caches
  derived lexical statistics, not full document content. Hashed lexical
  statistics can be vulnerable to dictionary guessing; hashing is not encryption.
- The initial retrieval fixture baseline passed 12/13 cases, with 90.9%
  top-1 hit rate, recall@3, MRR and passage recall on 11 answerable cases,
  and correct abstention on both negative cases. The vocabulary-mismatch
  case is a known lexical failure, not excluded from scoring. The local
  CLI replay reproduced all benchmark metrics and passed the regression test. See
  [retrieval evaluation](docs/retrieval-evaluation.md).
- Semantic embeddings, vector and hybrid retrieval are not yet included.
  Model inference remains dependent on hardware and provider.

Development: [PR #9](https://github.com/building-for-fun/forgeAI/pull/9).

## [0.3.0] — Intelligent context engine — 2026-12-27

Forge can now discover and select relevant local documentation before asking a
model to answer a project question. Earlier versions relied more on manually
specified sources or on the model deciding which files to read. Moving that
work into local retrieval makes evidence selection more predictable, especially
for smaller local models.

### Added

- **Heading-aware lexical retrieval.** BM25 ranks document chunks using local
  term statistics and heading matches. Evidence includes original line ranges,
  matched terms, scores, clipping metadata and no-match fallbacks.
- **Focused named-source questions.** Answer a question about a named text
  document without exploring unrelated implementation files.
- **Automatic documentation discovery.** Project-scoped questions can list
  eligible files, read up to eight documents (128 KiB each), and select up to
  three relevant sources before synthesis. All reads use the existing
  permission-aware registry.
- **Inference telemetry.** Headless results and SDK events report first chunk
  and visible-content latency, stream inactivity, chunk/content counts,
  provider-reported usage, completion reason and request outcome.
- **Optional byte-bounded reads.** Discovery can skip unusually large files
  and rejects symbolic-link paths for bounded reads.

### Fixed and improved

- Quoted CLI example questions no longer inflate lexical scores; original
  excerpts and citation line ranges are preserved.
- Discovery respects tool allowlists and stops on rejected reads. If a
  bounded scan finds no suitable evidence, Forge reports the limitation
  instead of guessing.
- Project-question synthesis requests concise, source-grounded answers and
  distinguishes missing evidence from established facts.
- Context traces describe evidence choices and model timings without including
  raw prompt or file contents in the diagnostic metadata.

### Try it

```bash
forge --profile general -p "What does docs/todo.md say about Windows sandbox?" --trace-context
forge --profile general -p "How does Forge enforce command permissions?" --trace-context --output-format json
```

### Compatibility and known limitations

- No new database, model or embedding dependency is required. Existing profiles
  and the permission model are retained.
- Retrieval is document-only and bounded, not a full code audit, semantic
  search or persistent index in this version.
- Citations and checklist coverage do not prove factual correctness. Models
  may still misinterpret evidence. Timings vary by model and hardware.

[Release](https://github.com/building-for-fun/forgeAI/releases/tag/v0.3.0)
· [Changes since 0.2.0](https://github.com/building-for-fun/forgeAI/compare/v0.2.0...v0.3.0)
· [Implementation PR](https://github.com/building-for-fun/forgeAI/pull/8)

## [0.2.0] — General runtime and context foundations — 2026-12-27

Forge expands beyond coding into general-purpose, local-first assistance.
The new profile reuses the same model providers, session and permission
infrastructure while offering a more suitable tool surface for research,
writing, planning and document work.

### Added

- **General-purpose profile.** Opt in from the CLI, interactive UI or SDK;
  coding remains the default. Profile-specific sessions separate coding and
  general histories. Existing unprofiled sessions are treated as coding.
- **Bounded document analysis.** Requests to summarize notes in a directory
  gather up to three visible text documents, at most 60 lines per file for this
  route, before synthesis.
- **Source-aware action plans.** Explicit named-file and Markdown checklist
  routes prioritize evidence over tool-loop exploration. When a full document
  does not fit, the open-item index preserves extracted items that fit,
  with line references and explicit coverage.
- **Context observability.** `--trace-context` exposes routing, budgets,
  selected tools, evidence representations and truncation metadata.
- **Deterministic checklist verification.** Headless and SDK results report
  reference coverage, missing/duplicate references, ordering, weak lexical
  checks and incomplete responses without another model call.

### Fixed and improved

- Enforce model-facing tool allowlists and explicit iteration caps.
- Add model deadlines and progress visibility to distinguish waiting for
  inference from running filesystem tools.
- Detect provider output-limit truncation; incomplete tool arguments are
  not executed and partial output is not reported as a success.
- Preserve checklist coverage where the selected open-item index fits.

### Try it

```bash
forge --profile general
forge --profile general -p "Summarize the notes in this directory"
forge --profile general -p "Create an action plan based on docs/todo.md" --trace-context --output-format json
```

The SDK also accepts `profile: "general"` in `runForge`.

### Compatibility and known limitations

- General mode omits built-in coding, shell, Git and subagent tools from the
  model-facing surface and skips automatic code verification. Profiles are
  not a security sandbox; approvals, hooks and trust still apply.
- Routing is conservative and explicit; semantic retrieval is not included.
  Checklist reference verification does not establish semantic truth.
- Dedicated browser, media-editing and automation tools are not built in.

[Release](https://github.com/building-for-fun/forgeAI/releases/tag/v0.2.0)
· [Changes since 0.1.0](https://github.com/building-for-fun/forgeAI/compare/v0.1.0...v0.2.0)
· [Implementation PR](https://github.com/building-for-fun/forgeAI/pull/4)

## [0.1.0] — Initial package release — 2026-12-26 (UTC)

The first versioned package release establishes Forge as a local-first coding
assistant for the terminal, with Ollama as the default model runtime. It
combines the agent loop, editing tools, integrations and distribution workflow
into an installable package.

### Highlights

- **Terminal and headless use.** Interactive TUI, readline fallback, one-shot
  prompts, structured JSON/stream-JSON and a programmatic SDK.
- **Coding workflow.** File reads, search, edits, multi-file edits, plan/build
  modes, previews, session persistence, resume and rewind, repo navigation,
  diagnostics and language-server operations.
- **Extensibility.** Skills, custom agents, MCP servers, slash commands,
  project instructions, hooks, background processes and hosted
  OpenAI-compatible provider configuration.
- **Local model setup.** Ollama model tuning, model selection, adaptive
  context sizing and optional vision support for image attachments.
- **Safety.** Tool approvals, project trust, allow/ask/deny rules, audit
  logging, credential redaction and OS-level shell sandboxing where supported.
- **Distribution and CI.** Scoped npm package, tag-based GitHub Packages
  publishing and downloadable GitHub Release tarballs, with independent
  release artifact publication and validation of the packaged CLI.
  npmjs publishing remains disabled.

### Try it

```bash
forge doctor
forge --repl
forge -p "Review this project" --plan --output-format json
```

See the [versioned README](https://github.com/building-for-fun/forgeAI/blob/v0.1.0/Readme.md)
for installation and local model setup.

### Requirements and limitations

- Node.js 22+ is required; the full-screen TUI requires Node 26+ with
  experimental FFI support. Older supported versions use readline.
- Local model capabilities and latency depend on model size and hardware.
  Hosted inference is optional and requires provider credentials.
- Sandbox availability is platform-dependent; tools remain subject to
  permission decisions. GitHub Packages installs require authentication.

[Release](https://github.com/building-for-fun/forgeAI/releases/tag/v0.1.0)
· [Initial release commit history](https://github.com/building-for-fun/forgeAI/commits/v0.1.0)

## Release cadence and contribution notes

- Add user-facing changes to Unreleased in the same PR as implementation.
  Include motivation, configuration or examples, compatibility and limitations
  where relevant. Do not claim unvalidated capabilities or universal speedups.
- Use patch releases for compatible fixes and minor releases for validated
  capability milestones.
- When preparing a release, promote Unreleased notes to an exact version
  heading, start a fresh Unreleased section and update the manifest and
  lockfile together. Keep released sections as historical snapshots.
- Merge to main, wait for CI, then push the matching immutable version tag.
  GitHub release descriptions use the matching version section instead of
  autogenerated PR titles. See [release instructions](docs/releasing.md).
