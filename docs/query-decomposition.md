# Adaptive context: query decomposition

Forge's experimental adaptive context engine can split a narrowly supported
compound project-documentation question into two facets. Both facets independently
rank the same authorized, redacted document scan.

## Try it

```bash
FORGE_QUERY_DECOMPOSITION=1 npm start -- --profile general \
  -p "What are Forge command permissions and session persistence?" \
  --trace-context --output-format json
```

For a reproducible retrieval-only benchmark, no Ollama or chat model is needed:

```bash
FORGE_QUERY_DECOMPOSITION=1 npm run eval:retrieval:holdout
```

Use `-- --json` to inspect the baseline and adaptive reports.
To compare with the existing optional grounded embedding fallback, run the
same benchmark with `FORGE_SEMANTIC=1 FORGE_SEMANTIC_GROUNDING=1
FORGE_EMBED_MODEL=nomic-embed-text` in addition to the decomposition flag.
This comparison uses the local embedding model for eligible unsplit and per-facet misses.

For a focused check of the facet-specific fallback (separate from the frozen
holdout), use:

```bash
FORGE_SEMANTIC=1 FORGE_SEMANTIC_GROUNDING=1 FORGE_EMBED_MODEL=nomic-embed-text \
  node --import tsx src/eval/retrieval-adaptive.ts
```

This benchmark explicitly enables decomposition, compares with decomposition
alone and reports real embedding outcomes; it does not call a chat model.

## Scope and bounds

- Opt-in; existing behavior is unchanged by default.
- Only the existing project-question route is affected. Named-source requests
  and general agent turns are unchanged. The project question still needs
  the existing Forge/project qualifier.
- Deliberately narrow parser: coordinated "what is/are", "where is/are",
  and "how long do/does ... last/expire/stay valid" questions, with exactly
  two multi-word facets. Alternatives, comparisons, explicit paths, and
  longer or unsupported constructions keep their ordinary retrieval route.
- A single listing and at most eight authorized documentation reads; rejected
  reads stop discovery before either facet ranks evidence.
- Each facet gets half of one normal source excerpt budget (minus a small
  separator allowance); at most one source per facet. Same-path results are
  merged into one tool result. When the budget is below 600 characters,
  ordinary retrieval is used. This is a bound on excerpt text, not the entire
  model prompt or JSON trace.
- Two lexical scoring passes over the same bounded corpus; no extra chat
  requests. With `FORGE_SEMANTIC=1`, only facets with no usable lexical excerpts
  receive semantic fallback, sequentially. All missing facets share one
  `FORGE_EMBED_TIMEOUT_MS` window and at most 64 candidate document chunks:
  64 for one miss or 32 each for two misses, plus one query embedding per
  attempted facet. Existing concept grounding and optional vector caching
  apply independently. No additional file reads. Unsplit queries are unchanged.
  This is not hybrid rank fusion; weak but nonempty lexical results still
  bypass embeddings.
- A selected facet means lexical or semantic evidence was found, not that the evidence
  entails an answer. The synthesizer is instructed to address each facet and
  acknowledge missing evidence. Partial lexical matches can still be wrong.

## Explainability

`context_trace[].discovery.decomposition` reports the parser method,
per-facet excerpt budget, semantic chunk cap per missing facet, whether a
fallback was deferred because the shared deadline elapsed, facet query,
selection status, retrieval method (`lexical`, `semantic`, or `none`), source
path, line ranges, scores, corpus ranking counts, and per-facet semantic
status and diagnostics (including failed, skipped-lexical and no-match).
The aggregate ranking/index counters count work across both passes (not unique
documents or cache entries); legacy selected scores refer to each path's first
selected facet. Scores from separate facets are not directly comparable.
No additional source text or vectors are placed in the decomposition trace.

## Offline validation

The unchanged synthetic holdout contains 22 cases:

| Metric | Lexical | Lexical + decomposition |
| --- | ---: | ---: |
| Strict passes | 13/22 | 14/22 |
| Multi-source passes | 2/3 | 3/3 |
| Passage recall | 63.3% | 66.7% |
| False-positive queries | 3 | 3 |
| Denied cases handled correctly | 1/1 | 1/1 |

The recovered case asks about job timeout and token expiration together. The
two facets select the runner and identity documentation respectively.
Focused offline tests also exercise one missing facet (lexical plus grounded
semantic), two missing facets, candidate caps, same-file merging, permission
denials, failed embeddings and correct abstention accounting using mock vectors.
The existing grounded-semantic run is a separate measurement; the above numbers
do not include embeddings. These fixture results do not establish general
retrieval accuracy, actual answer quality, or inference speed improvements.

## Local Nomic validation (2026-12-28)

A user-reported run using `nomic-embed-text`, semantic grounding enabled, and
no explicit score override in the supplied command produced:

| Holdout metric | Lexical | Adaptive + grounded semantic |
| --- | ---: | ---: |
| Strict passes | 13/22 | 16/22 |
| Multi-source passes | 2/3 | 3/3 |
| Passage recall | 63.3% | 80% |
| Hit@1 | 66.7% | 80% |
| False-positive queries | 3 | 3 |
| Negative abstention | 50% | 50% |
| Denied reads handled correctly | 1/1 | 1/1 |
| Embedding failures | 0 | 0 |

The previous grounded-semantic-only run passed 15/22. On the focused,
separate four-case corpus, decomposition alone and adaptive both passed 2/4,
but passage recall improved from 25% to 50%, and hit@1 from 50% to 100%.
The publication/revision facet matched, while the mutation/journal facet
returned `no-match` in both compound questions. Both negative cases passed.
These observed results are not a claim of broader model quality. The effective
score cutoff and best candidate scores were not included in the supplied
console output. Inspect the per-facet diagnostic table or JSON trace before
changing thresholds. A `no-match` can indicate a below-threshold score or an
excerpt that could not fit the allocated context budget.

The holdout remains frozen. Do not lower the default threshold merely to pass
the focused corpus; separately validate false positives and abstention.

### Follow-up score diagnostics

A second user-reported Nomic run confirmed the effective threshold was 0.45.
The mutation/journal facet had one grounded candidate in `docs/ledger.md`
(scored 0.400286), and the publication/revision facet had one in
`docs/releases.md` (scored 0.498135). The out-of-domain facets had zero eligible
candidates. This identifies a score rejection rather than a candidate-discovery
failure for the mutation/journal facet. It does not justify a global threshold
change.

Run a fixed-cutoff diagnostic sweep over both corpora:

```bash
FORGE_SEMANTIC=1 FORGE_SEMANTIC_GROUNDING=1 FORGE_EMBED_MODEL=nomic-embed-text \
  node --import tsx src/eval/retrieval-adaptive-calibration.ts
```

The CLI compares 0.25–0.50 in 0.05 steps, also including the configured cutoff
if different. It reuses validated embedding batches in bounded memory within
each corpus, does not persist vectors, and reports strict passes, passage recall,
false positives, denied cases and failed semantic cases. Use `--json` for
case-level outcomes. No product cutoff is chosen automatically.
Both corpora have now been inspected during development; a separate unseen
evaluation is needed before promoting any tuned settings.
