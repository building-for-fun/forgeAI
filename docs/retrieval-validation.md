# Retrieval validation after freezing recovery

## Reported development-regression run

Nomic embed text, configured cutoff 0.40, grounded semantic retrieval,
no chat requests or persistent cache. User-reported execution on the
22-case inspected synthetic regression corpus:

| Mode | Strict passes | Passage recall | False-positive queries | Negative abstention | Embedded chunks |
|---|---:|---:|---:|---:|---:|
| Adaptive | 16/22 | 80% | 3 | 50% | 2 |
| Guarded fusion | 16/22 | 66.7% | 0 | 100% | 3 |
| Guarded recovery | 19/22 | 80% | 0 | 100% | 4 |

All modes passed the denied-read case and reported no embedding failures.
Recovery regained consent, cross-approval and cross-lifetime. The
single-concept anchor matches scored 0.708459 and 0.781029; shared-prefix
approval facets used lexical retrieval only. Three paraphrase misses remain.
This result is not a generalization estimate because the corpus was inspected
during implementation.

## New corpus: gallery-validation-v1

Freeze the retrieval code, flags and threshold at the reported setting.
The synthetic gallery workspace and expected passages in
`src/eval/retrieval-validation-fixtures.ts` are separate from both existing
corpora and authored after the algorithm was frozen. It is not a blind,
third-party or real-world benchmark. Do not tune using these cases and then
describe the same suite as unseen validation.

| Category | Count |
|---|---:|
| Direct | 6 |
| Paraphrase | 6 |
| Multi-source | 4 |
| Hard negative | 6 |
| Out of domain | 2 |
| Denied | 1 |
| Total | 25 |

The hard negatives include shared literal anchors, unsupported qualifiers,
and statements not established in the source. A strict pass requires all
expected passages, no extra selected sources, or correct abstention for
negative queries. These are retrieval tests, not chat-answer accuracy.

```bash
FORGE_SEMANTIC=1 FORGE_SEMANTIC_GROUNDING=1 \
FORGE_EMBED_MODEL=nomic-embed-text FORGE_EMBED_MIN_SCORE=0.40 \
npm run eval:retrieval:validation
```

The comparison enables decomposition, fusion and recovery in their respective
modes itself. Run with `-- --json` for the full report. Without semantic
retrieval there is only a lexical baseline. All modes use the same authorized
synthetic workspace, 1,600-character source budget and no persistent cache.

## Offline baseline (before live validation)

Lexical strict passes 14/25; passage recall 84.375%; false positives 5/8;
negative abstention 37.5%; denied correct 1/1; extra sources 2. This is not
a target to optimize the fixture against. Live semantic metrics are pending.

## Release decision

Compare guarded recovery with adaptive and guarded fusion, including losses
on answerable questions, false positives and embedding failures. Any denied
read failure blocks release. No setting should be promoted on these
synthetic results alone. Keep the experimental retrieval flags opt-in;
document limitations, and repeat on a new corpus if changing the algorithm.
