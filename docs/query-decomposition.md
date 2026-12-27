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
  Without the additional fusion flag described below, nonempty lexical
  results still bypass embeddings.
- A selected facet means lexical or semantic evidence was found, not that the evidence
  entails an answer. The synthesizer is instructed to address each facet and
  acknowledge missing evidence. Partial lexical matches can still be wrong.

## Explainability

`context_trace[].discovery.decomposition` reports the parser method,
per-facet excerpt budget, semantic chunk cap per missing facet, whether a
fallback was deferred because the shared deadline elapsed, facet query,
selection status, retrieval method (`lexical`, `semantic`, `fusion`, or `none`), source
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

### Reported calibration results (Nomic, grounding on)

| Cutoff | Focused strict passes | Focused passage recall | Holdout strict passes | Holdout false positives |
| ---: | ---: | ---: | ---: | ---: |
| 0.25 | 4/4 | 100% | 16/22 | 3 |
| 0.30 | 4/4 | 100% | 16/22 | 3 |
| 0.35 | 4/4 | 100% | 16/22 | 3 |
| 0.40 | 4/4 | 100% | 16/22 | 3 |
| 0.45 | 2/4 | 50% | 16/22 | 3 |
| 0.50 | 2/4 | 25% | 16/22 | 3 |

Holdout passage recall was 80% throughout; focused false positives were zero,
both denied cases passed and no embedding failures occurred in these runs.
There were 8 provider requests and 52 reused requests. The 0.40 cutoff is
a useful next **experimental** Nomic setting, not a promoted default. The
three remaining lexical false positives did not change at any cutoff.

## Experimental guarded reciprocal rank fusion (RRF)

Set `FORGE_RETRIEVAL_FUSION=1` in addition to
`FORGE_SEMANTIC=1` and `FORGE_SEMANTIC_GROUNDING=1`. Without all three flags,
retrieval is unchanged. This applies to both ordinary project questions and
decomposed facets; decomposition itself remains independently opt-in.

A multi-term query with a best lexical passage matching fewer than two
distinct terms or less than 60% of its query terms is treated as weak for
this experiment. Stronger results and single-term queries retain the lexical
fast path. Empty lexical results retain the existing semantic fallback.

For weak results only, run the existing grounded semantic ranker. Consider
only sources with accepted semantic excerpts. Reorder those sources with
source-level reciprocal rank fusion, adding 1/(60 + rank) from each ranking
in which a source appears. The lexical-only candidates are ineligible; the
selected evidence is the actual semantic excerpt, not an unrelated lexical
passage from the same document. No semantic support or failed embeddings
means the weak evidence is withheld; this can increase false negatives.
Trace carries lexical term counts, ranks, fused scores and paths, not raw
document text or vectors. A fused score is not a confidence probability or
evidence of entailment.

At most three ranked candidates per ranker, one document scan, the existing
64 candidate chunk bound, one shared semantic timeout for facets, and the
same excerpt budgets are retained. Additional embedding work is possible
when lexical evidence is weak; there are no extra chat calls.

Compare both modes at identical settings:

```bash
FORGE_SEMANTIC=1 FORGE_SEMANTIC_GROUNDING=1 \
FORGE_EMBED_MODEL=nomic-embed-text FORGE_EMBED_MIN_SCORE=0.40 \
node --import tsx src/eval/retrieval-fusion.ts
```

The comparison enables decomposition in both modes and fusion only in the
second. It shows strict passes, passage recall, false positives, denied cases,
embedding failures and changed queries. Use `--json` for detailed traces.
The inspected holdout is a regression corpus, not unseen validation; do not
promote this routing heuristic or cutoff solely because it improves this suite.


### Reported fusion comparison (Nomic, cutoff 0.40)

| Mode | Strict passes | Passage recall | False positives | Negative abstention |
|---|---:|---:|---:|---:|
| Adaptive | 16/22 | 80% | 3 | 50% |
| Guarded fusion | 16/22 | 66.7% | 0 | 100% |

Fusion rejected the three hard negatives (Redis, audit encryption, cloud),
but lost consent and parts of the approval and lifetime questions. Both
modes blocked the denied read and had no embedding failures. This is a
user-reported run on the already-inspected synthetic corpus, not a new
validation set. Neither the cutoff nor fusion is promoted to a default.

### Observational evidence assessment

Set `FORGE_EVIDENCE_ASSESSMENT=1` and use `--trace-context` for project
questions, or add that environment flag to the fusion benchmark above.
The trace reports separate exact-term and vocabulary-concept coverage for
lexical candidates (even when rejected by fusion) and selected passages,
independently for each decomposed facet. It includes union coverage and the
best individual passage per returned candidate. Missing-term labels derive
from the redacted query, not source text; at most 16 labels of 64 characters
are returned per coverage record. The assessment uses actual selected masked
passages, excluding synthetic excerpt labels and masked CLI prompt examples.
It makes no ranking, routing, or answerability decisions, adds no file reads
or model calls, and is disabled by default. Coverage is neither a confidence
score nor semantic validation; negation and relationships are not understood.
The fusion benchmark prints coverage gaps for changed cases; use `--json`
for the full comparison. A denied read never produces an assessment.


### Experimental evidence recovery

The assessment trace showed two kinds of valid evidence lost by the guarded
fusion route: single-concept questions (including token lifetime), and
coordinated requirements sharing a subject. The existing grounding vocabulary
is limited; an empty missing-concepts list is not evidence that all query
requirements are met.

Enable `FORGE_EVIDENCE_RECOVERY=1` together with the semantic, grounding and
fusion flags. In the weak lexical hit route only, when the original grounding
requires more concepts than the query supplies, allow a passage to become an
embedding candidate if it contains one recognized concept (including an
additional temporal concept for expiry/lifetime) and at least one independent
literal query anchor of four or more characters. Generic request verbs and
concept aliases do not count as anchors. Both signals must occur in the same
masked chunk. The configured cosine cutoff still applies; this is not an
unconditional lexical fallback. The original >=2-concept gate, strong lexical
fast path, scan limits, permissions, and defaults are unchanged. Embedding
failure remains fail-closed for weak hits. The grounding trace includes the
recovery method, eligible chunk count and anchor count, not raw source text.

With decomposition enabled, the narrow pattern “what SUBJECT is/are
needed/required for X and Y” keeps SUBJECT in both retrieval facets, instead
of requiring a single semantic passage to cover both operations. This reuses
the existing facet budgets and shared timeout. Unsupported constructions are
not split by the new rule.

Compare adaptive, guarded fusion and guarded recovery:

```bash
FORGE_SEMANTIC=1 FORGE_SEMANTIC_GROUNDING=1 \\
FORGE_EMBED_MODEL=nomic-embed-text FORGE_EMBED_MIN_SCORE=0.40 \\
FORGE_EVIDENCE_ASSESSMENT=1 FORGE_EVIDENCE_RECOVERY=1 \\
node --import tsx src/eval/retrieval-fusion.ts
````

Mock-vector tests recover three previously lost cases (16/22 → 19/22), with
zero false-positive queries on the inspected regression corpus. Actual Nomic
scores may differ. Anchor matching does not establish entailment and can admit
irrelevant chunks with a shared anchor; the negative cases and a fresh corpus
must be evaluated before changing defaults. No chat model calls or persistent
cache are used by this benchmark.


The subsequent user-reported live Nomic run at 0.40 confirmed 19/22 strict passes, 80% passage recall, zero false-positive queries, 100% negative abstention, and no embedding failures. See [post-freeze validation](retrieval-validation.md) for the next separate corpus.

The fresh gallery validation subsequently found identical 15/25 strict totals for adaptive, fusion and recovery, with recovery reintroducing three false positives relative to fusion. The [validation report](retrieval-validation.md) records the precision-recall trade-off; keep the experiment opt-in without tuning on this corpus.
