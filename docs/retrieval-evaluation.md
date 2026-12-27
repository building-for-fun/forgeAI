# Retrieval evaluation

The context engine should find the right evidence before asking a local model
to answer. This benchmark isolates that task from generation latency and model
quality. It invokes the production `discoverSources` function with simulated
tool responses from a fixed, synthetic documentation corpus.

## Run

```bash
npm run eval:retrieval
npm run eval:retrieval -- --json
npm test -- retrieval-eval
```

No model server, embeddings, network, extra dependency or persistent index is
needed. The benchmark reports misses even when its command completes normally;
the offline regression test checks baseline metrics and previously passing
cases.

## Metrics

| Metric | Meaning |
| --- | --- |
| Hit@1 | First selected document is among the expected documents. |
| Recall@3 | Fraction of expected documents among up to three selected sources. |
| MRR | Mean reciprocal rank of the first relevant document (zero if absent). |
| Passage recall | Fraction of labeled verbatim answer passages actually included in the selected excerpts. |
| Abstention accuracy | Fraction of negative cases returning no source for the expected reason (no match or denied read). |
| Passed | All labeled passages included, or correct abstention. |

Ranking and passage metrics are macro-averaged over answerable cases; abstention
is calculated separately on negative cases. The evidence budget is 1,600
characters per source. The benchmark uses real discovery and ranking logic with
mocked listing and read results; it does not test the underlying filesystem
permission system, routing, cache reuse or model synthesis.

## Initial baseline

`retrieval-baseline.json` records the complete deterministic report for
`bm25-corpus-v1`, including expected and selected paths and omitted passages.

| Metric | Baseline |
| --- | ---: |
| Cases passed | 12/13 |
| Hit@1 | 90.9% |
| Recall@3 | 90.9% |
| MRR | 0.909 |
| Passage recall | 90.9% |
| Abstention | 2/2 |

The remaining case asks where the record of mutations is kept, while the
document describes an audit log of write-class invocations. Exact-token
matching misses the answer. This is an intentional vocabulary-mismatch
challenge for future retrieval improvements. No scores have been filtered
to hide the miss.

This is a small synthetic regression baseline, not a production accuracy claim.
Expand with representative real-world questions and held-out labels before
choosing a hybrid retrieval strategy. Keep fixtures and labels fixed when
comparing retrieval methods. Review changes to the baseline explicitly; do not
automatically overwrite it to accept regressions.
