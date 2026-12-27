# Experimental local semantic retrieval

Forge's v0.4.0 lexical benchmark misses one query because it uses different
words than the passage that answers it. This first semantic milestone adds
an optional fallback, not full hybrid fusion.

## Try it

With a trusted local Ollama server running:

```sh
ollama pull all-minilm
FORGE_SEMANTIC=1 npm run eval:retrieval -- --json
```

Compare with the existing offline baseline:

```sh
npm run eval:retrieval -- --json
```

The semantic-enabled benchmark calls the embedding model only on lexical
misses, never the chat model. Examine the `semantic-gap` and `unanswerable`
cases, and look at their semantic statuses as well as aggregate metrics.
A failed embedding request is not counted as a correct negative abstention.

For live project questions, use the general profile and a question naming
Forge or this project, ending in a question mark:

```sh
FORGE_SEMANTIC=1 npm start -- --profile general \
  -p "Where does Forge keep a record of mutations?" \
  --trace-context --output-format json
```

Check `context_trace[].discovery.semantic` for the status:
`skipped-lexical`, `no-candidates`, `matched`, `no-match`, or `failed`.
The trace also includes the configured embedding model, `bestScore`,
and up to five `topCandidates` with source paths, line ranges and cosine
scores, including rejected candidates. Scores are rounded for display.
No additional embedding calls are required. A failed or incomplete request
does not expose partial candidate rankings. The console evaluation shows
the best score and top source alongside each case.

### Calibrating the threshold

Run the JSON benchmark and compare the expected audit passage's rank and
score in the `semantic-gap` case with the best score in the
`unanswerable` case. A lower threshold is worth testing only when the
answer-bearing passage ranks high and the negative case remains below it.
Do not tune the default to a single fixture; validate with additional
held-out queries and report false positives. If the wrong passage ranks
first, compare a different embedding model instead.

For a bounded one-run cutoff comparison:

```sh
FORGE_SEMANTIC=1 FORGE_EMBED_MODEL=nomic-embed-text npm run eval:retrieval:calibrate
FORGE_SEMANTIC=1 FORGE_EMBED_MODEL=embeddinggemma npm run eval:retrieval:calibrate -- --json
```

The calibration tool evaluates real source selection on the unchanged fixture
corpus across 0.1–1 in 0.025 increments plus the configured cutoff. It replays
validated embedding batches from memory (up to 256 vectors; no persistence)
and reports model requests, reuses, failed cases and false positives. A
failed request is not counted as successful abstention. All-pass cutoffs
are descriptive fixture results, not a trained production confidence
threshold. Evaluate held-out questions before changing defaults.

Nomic recovered the audit passage in the observed fixture run but the
negative question's top score (0.534258) exceeded the audit score (0.530189).
This illustrates why absolute cosine thresholds cannot always separate
answerable from unanswerable queries.

The ordinary discovery ranking and matchedFiles statistics remain lexical;
semantic excerpt scores are cosine similarities, not comparable BM25 scores.

## Settings

| Variable | Default | Meaning |
| --- | --- | --- |
| FORGE_SEMANTIC | off | Set to 1 to enable fallback. |
| FORGE_EMBED_MODEL | all-minilm | Supported local models: all-minilm, nomic-embed-text, embeddinggemma (supported standard tags). |
| FORGE_EMBED_PORT | 11434 | Port on 127.0.0.1 only. |
| FORGE_EMBED_MIN_SCORE | 0.45 | Minimum cosine score (0.1–1), provisional, not a probability. |
| FORGE_EMBED_TIMEOUT_MS | 60000 | Shared embedding deadline, 1000–180000 ms. |

### Compare embedding models

Use identical benchmark fixtures and inspect the top candidate scores, rather
than comparing aggregate pass counts alone:

```sh
ollama pull nomic-embed-text
FORGE_SEMANTIC=1 FORGE_EMBED_MODEL=nomic-embed-text npm run eval:retrieval -- --json
```

Forge explicitly distinguishes query and document batches: Nomic uses its
[retrieval task prefixes](https://huggingface.co/nomic-ai/nomic-embed-text-v1.5),
EmbeddingGemma uses its [retrieval prompts](https://gemma.ai/models/embeddinggemma/model-card-v1/),
and MiniLM uses plain input. Cosine score scales vary across models; the
same cutoff is a starting point, not a calibrated confidence level.
The MiniLM replay ranked the expected audit passage second; merely lowering
the cutoff would admit the higher-scoring unrelated passage as well.

Pull the chosen model yourself. Forge does not download it. The embedding
client calls Ollama's [embed API](https://docs.ollama.com/api/embed), keeps the
model loaded for a short 30-second duration, and rejects redirects. The local
server must be trusted; a loopback address cannot guarantee that a custom
server or proxy never forwards data. No chat provider API key is used.

## Design and limits

- Reuse existing authorized, redacted discovery results; stop on denied reads.
- The lexical ranker runs first. Only when no usable evidence is selected does
  semantic fallback start. Redaction-off settings disable it entirely.
- Reuse Markdown line-aware chunks, masking quoted CLI question examples before
  embedding. Sample up to 64 nonempty chunks round-robin across documents.
- Embed one query and batches of at most eight texts; validate dimensions, values,
  and norms before cosine ranking. Bound response payloads, enforce a shared
  deadline, and propagate cancellation.
- Select up to three files with the original line ranges and existing evidence
  budget. Discard the entire semantic result on a transport or vector error.

By default, no vectors or raw excerpts are persisted. Embedding inference
may load a second model, which costs RAM and time. Lexical hits remain unchanged,
so this cannot correct an irrelevant lexical hit yet. Bounded sampling can miss
later chunks. Cosine thresholding is experimental and does not prove that a
passage answers a question. Real model quality must be measured with the
evaluation command, including incorrect retrieval on negative cases.

The offline test uses controlled synthetic vectors to verify the mechanics,
not the quality of an actual embedding model. Persistent vector caching is separately opt-in; general fusion of lexical
and semantic results remains a planned milestone.


## Experimental concept grounding

Both Nomic and EmbeddingGemma had no all-pass cutoff across the observed
37-point calibration sweeps. The optional grounding mode adds a transparent
lexical-concept gate before semantic ranking:

```sh
FORGE_SEMANTIC=1 FORGE_SEMANTIC_GROUNDING=1 \
FORGE_EMBED_MODEL=nomic-embed-text npm run eval:retrieval -- --json
```

- BM25 still takes precedence; grounding does not modify lexical hits.
- On a lexical miss, identify concepts from a small, explicit software
  vocabulary in `src/session/retrieval-concepts.ts`. Require at least two
  distinct concepts from the query. All recognized query concepts must occur
  in the same candidate chunk, after masking quoted CLI questions.
- Embed only supported chunks and apply the normal cosine threshold.
  No eligible candidate means no embedding calls and no semantic evidence.
- The trace includes the concept IDs, eligible/rejected chunk counts and
  why grounding did not admit a candidate. This is not a learned probability
  or a proof that the source answers the question.

The initial vocabulary is curated and English/software-oriented: it can miss
valid paraphrases, and unrelated text can share the same concepts. The
original fixture is development data, not a held-out quality benchmark; the
mock-vector regression test also checks independent vocabulary examples,
single-concept negatives, split concepts, and masked examples. Keep the
feature optional until broader and live-model evaluation is complete.
This is a constrained hybrid fallback, not general BM25/vector rank fusion.
Grounding does not change the default raw semantic fallback mode.


## Optional persistent document embedding cache

The live grounded Nomic development run passed 13/13 cases. It embedded a
single answer-bearing chunk for the paraphrased audit query and no chunks
for the unrelated query. This is not independent held-out accuracy.

To reuse document vectors between CLI processes, run the same command twice:

```sh
FORGE_SEMANTIC=1 FORGE_SEMANTIC_GROUNDING=1 FORGE_EMBED_CACHE=1 \
FORGE_EMBED_MODEL=nomic-embed-text npm run eval:retrieval -- --json
```

Inspect the `semantic-gap` result under `semantic.cache`: a cold run should
miss and store the eligible chunk; a warm run should hit it and report zero
freshly embedded document chunks. The query is still embedded each time.
The result and source ranges should remain unchanged. The fixture benchmark
uses synthetic documents; real project queries access authorized project
documents. The calibration command never uses this persistent cache.

The cache lives under `$FORGE_HOME/embeddings` (default
`~/.forge/embeddings`), in a working-directory-namespaced SQLite database.
It stores hashed keys and finite Float64 document vectors only, with a
logical limit of 256 vectors per namespace and 4096 dimensions per vector
(8 MiB of maximum vector payload, excluding SQLite overhead). It checks
the installed model tag and digest through the loopback Ollama model-list
API before accessing the cache. Modified formatted input or a changed
model digest cannot hit the previous key. Changing a model during an
in-flight request is not atomic: avoid doing so.

No raw source or query texts are stored by this cache. Vector values and
hashes can nevertheless reveal information about source material and are
not encrypted. Keep the local Forge home private; opt out for sensitive
projects. This feature refuses unsafe cache file locations and disables
itself when redaction is off. SQLite or model metadata failures fall back
to fresh embeddings rather than failing the query. Cache hits do not
bypass file reads, permission checks, grounding, or the evidence budget.
