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
This comparison uses the local embedding model for eligible unsplit misses.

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
- Two lexical scoring passes over the same bounded corpus, no extra model
  requests. The existing semantic fallback is deferred for decomposed queries;
  unsplit queries retain existing semantic options. This is not hybrid fusion.
- A selected facet means lexical evidence was found, not that the evidence
  entails an answer. The synthesizer is instructed to address each facet and
  acknowledge missing evidence. Partial lexical matches can still be wrong.

## Explainability

`context_trace[].discovery.decomposition` reports the parser method,
per-facet budget, whether semantic retrieval was deferred, facet query,
selection status, source path, line ranges, scores and corpus ranking counts.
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
The existing grounded-semantic run is a separate measurement; the above numbers
do not include embeddings. These fixture results do not establish general
retrieval accuracy, actual answer quality, or inference speed improvements.
