# Separate retrieval evaluation corpus

The original 13-case development benchmark was used while designing the
concept-grounded semantic fallback. A 13/13 result there is not enough to
establish general retrieval quality.

This second, separately authored synthetic project corpus has seven eligible
documents and 22 labeled questions. The fixture is deliberately frozen
before scoring; do not edit labels or vocabulary to make the score look
better. It is a development-time independent challenge set, not a blind
or randomly sampled real-world test.

| Category | Cases | Lexical baseline passed |
| --- | ---: | ---: |
| Direct | 6 | 6 |
| Paraphrase | 6 | 1 |
| Multi-source | 3 | 2 |
| Hard negative | 4 | 1 |
| Out of domain | 2 | 2 |
| Denied read | 1 | 1 |
| Total | 22 | 13 |

The lexical baseline is saved in `retrieval-holdout-baseline.json`.
Passage recall is 63.3% on answerable cases; source precision 66.7%;
correct abstention is 3/6 negative queries; the denied read passed.
Three hard negatives retrieved partial lexical matches despite no answer
being present. A multi-source question missed one source.

## Run

```sh
npm run eval:retrieval:holdout
FORGE_SEMANTIC=1 FORGE_SEMANTIC_GROUNDING=1 \
FORGE_EMBED_MODEL=nomic-embed-text npm run eval:retrieval:holdout -- --json
```

The semantic invocation compares the actual production discovery path
against the lexical run and prints per-case results. Persistent document
caching is disabled in this benchmark so it cannot affect model comparison.
Real inference time and synthesis accuracy are not measured.

In addition to the original metrics, the separate benchmark reports:

- **Strict passed:** all expected answer passages included and no unrelated
  selected sources (or correct abstention).
- **Macro source precision:** fraction of selected sources expected by the
  label, averaged across answerable cases; zero when no source is selected.
- **Extra sources:** selected paths not among expected paths on answerable cases.
- **Negative abstention:** correct no-match behavior separately from denied reads.
- **False-positive queries:** unanswerable cases that selected any source.
- **Embedding failures and freshly embedded document chunk counts.**

Source precision cannot catch irrelevant text within an otherwise expected
document. Labels only assess retrieval, not factual answer correctness.
The offline test checks the frozen baseline and allows improvements rather
than requiring identical ranking outcomes. No live quality gate is imposed
on the experimental models.


## Observed live grounded Nomic results

The separately authored corpus improved from 13/22 to 15/22 (strict pass
counts matched the ordinary pass counts). Top-1 accuracy increased from
66.7% to 80%, and passage recall/recall@3 from 63.3% to 76.7%. Macro source
precision was 80%, with no extra paths on answerable questions. Only two
document chunks were embedded, and there were no embedding failures.
Negative abstention remained 3/6; denied read behavior was correct (1/1).

Two paraphrases were recovered (isolation and release); three returned
no grounded candidates (log, cache, failure). The cross-lifetime case
still lacked a second source. Redis, audit encryption and cloud region
queries still selected partial lexical matches. These are known gaps in
concept coverage, multi-source coverage, and lexical evidence qualification.
The semantic fallback does not address existing lexical hits. No ranking
changes were made in response to these evaluation labels.
