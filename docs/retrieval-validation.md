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
a target to optimize the fixture against.

## Reported live validation (Nomic, cutoff 0.40)

| Mode | Strict passes | Passage recall | False positives | Negative abstention | Embedded chunks |
|---|---:|---:|---:|---:|---:|
| Lexical | 14/25 | 84.375% | 5/8 | 37.5% | 0 |
| Adaptive | 15/25 | 87.5% | 5/8 | 37.5% | 0 |
| Guarded fusion | 15/25 | 43.75% | 0/8 | 100% | 1 |
| Guarded recovery | 15/25 | 59.375% | 3/8 | 62.5% | 8 |

All four modes correctly rejected the denied read (1/1), with zero embedding
failures. Recovery passed 9/16 answerable cases and 5/8 negative cases;
fusion passed 6/16 answerable cases and 8/8 negatives. Adaptive passed
11/16 answerable cases and 3/8 negatives. The equal strict total masks a
substantial precision-recall trade-off.

Recovery restored three answerable cases relative to fusion: audit paraphrase,
cross-expiration and cross-approval. It also introduced three false-positive
selections relative to fusion: biometric approval, sharing-link extension and
audit signatures. Those questions share vocabulary with genuine documentation,
but the requested facts are unsupported.

Five single-source answerable failures had no semantic candidates:
direct-input, paraphrase-duplicates, paraphrase-revoke,
paraphrase-render-errors and paraphrase-throttle. Cross-storage missed both passages; cross-export
missed its billing passage.

## Release decision

The generalization check does not support promoting guarded fusion or recovery
as a default. The recovery rule increases candidate eligibility but cannot
establish that a passage answers the user's specific claim. Lowering the
cutoff or adding vocabulary from this corpus is not a validated solution.
Keep the experimental flags opt-in and publish these results alongside the
earlier 19/22 regression result. No algorithm or threshold change was made
in response to this run.

For the next reliability milestone, evaluate answer-level citation grounding,
correct abstention, and end-to-end agent performance on real project tasks;
measure latency and resource use separately. Distinguish retrieval failure
from generation failure. Any future grounding changes require a new
post-freeze corpus; these 25 cases are now regression cases rather than
unseen validation. Any denied-read failure blocks release.

The opt-in implementation may be considered for a release explicitly labeled
experimental, subject to CI and maintainer approval; it is not a validated
default retrieval upgrade.
