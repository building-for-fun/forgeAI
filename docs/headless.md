# Headless mode

Run Forge non-interactively for scripts, CI and automation. No TUI, no Node 26 needed (Node 22+ works).

```bash
forge -p "your prompt" [options]
forge "your prompt"             # same, text output
echo "your prompt" | forge -p   # prompt from stdin
git diff | forge -p "review this diff"   # stdin is appended to the prompt
```

Without the global `forge` command, use `npx tsx src/index.ts -p "..."`.

## Options

| Option | Description |
|---|---|
| `-p`, `--print` | Headless mode. Optional; a bare prompt also runs headless. |
| `--output-format <fmt>` | `text` (default), `json`, or `stream-json`. |
| `--yes`, `--yolo` | Auto-approve write operations (file edits, git commits, etc.). |
| `--profile code\|general` | Select the coding (default) or general-purpose runtime. |
| `--trace-context` | Include selected tool/evidence metadata and routing in the headless output. |
| `--plan` | Read-only tools only; the answer is a plan, nothing is changed. |
| `--allowed-tools a,b,c` | Restrict which tools the model may use (see `/tools` in the TUI for names). |
| `--model <name>` | Override `LLM_MODEL` for this run. |
| `--cwd <dir>` | Run in another project directory. |
| `--max-turns <n>` | Cap tool-loop iterations (default 12). |
| `--append-system-prompt <text>` | Add instructions to the system prompt. |
| `-c`, `--continue` | Continue the latest saved session of this project. |
| `--resume <id>` | Continue a saved session; the id is `session_id` in the `json` / `stream-json` result. |
| `-h`, `--help` | Show usage. |

`--opt=value` syntax works too. Model/endpoint config comes from `LLM_BASE_URL`, `LLM_MODEL` and `LLM_API_KEY` (env, `~/.forge/.env`, or `./.env`).

## Permissions

There is no terminal to ask, so **writes are denied unless you pass `--yes`**. Denied operations are reported on stderr and the model is told they were rejected. `execute`-class tools remain denied by policy either way.

Use `--yes` only in directories you trust, ideally a throwaway checkout or CI workspace. For safe analysis, combine `--plan` or `--allowed-tools read_file,search_files,glob_files`.

## Output formats

**text** — only the final answer on stdout; progress and logs go to stderr/are omitted.

**json** — one JSON object on stdout; logs go to stderr:

```json
{"type":"result","is_error":false,"result":"The name is forge.",
 "tools":[{"name":"read_file","status":"success"}],
 "usage":{"promptTokens":7153,"completionTokens":128,"lastPrompt":7153},
 "duration_ms":16123}
```

On failure `is_error` is `true` and `result` holds the error message. A provider-reported `finish_reason: "length"` preserves the partial answer in `result`, sets `truncated: true` and `is_error: true`, and exits with code 1. No incomplete tool calls from that response are executed. SDK callers receive the partial `result` with `truncated: true`.

**stream-json** — newline-delimited JSON events as they happen, ending with the same `result` record:

```
{"type":"tool.started","name":"read_file"}
{"type":"tool.completed","name":"read_file","status":"success"}
{"type":"message.delta","text":"The name "}
{"type":"result","is_error":false,"result":"..."}
```

## Context engine (general profile)

For explicit read-only document work, Forge can collect the named source(s)
through the normal permission-aware registry **before** calling the model.
The synthesis request does not expose tools, avoiding the repeated model
round trips normally required to discover and read files.

```bash
forge --profile general -p "Create an action plan based on docs/todo.md" --trace-context --output-format json
forge --profile general -p "Compare Readme.md with docs/comparison-and-roadmap.md" --trace-context
forge --profile general -p "Read docs/todo.md and create an action plan using only its open checklist items. Do not investigate implementation files." --trace-context
```

The trace is metadata, not hidden model reasoning. Its `route` identifies
`source-analysis`, `directory-summary`, or the ordinary `agent` loop. For an
explicit open-checklist request (or an action plan based on a source containing open items), the context includes an index of unchecked
items with source line numbers and coverage counts. Tool output is still
bounded by the context budget; missing files or clipped evidence may make
answers incomplete. The router recognizes conservative, explicit relative
text-file requests, not every possible paraphrase. Ambiguous, compound and
write requests stay in the agent loop. Tool allowlists apply to both paths.

## Local relevance ranking

For focused questions with an explicit relative text source, Forge can rank
chunks before the synthesis request:

```bash
forge --profile general -p "What does docs/todo.md say about sandbox?" --trace-context --output-format json
forge --profile general -p "Using docs/safety.md, answer: How are command permissions enforced?" --trace-context
```

This first version uses BM25 lexical scoring with a heading-match boost,
camel-case token splitting, source line ranges and a strict excerpt character
budget. It uses the existing permission-aware read tool and redacts its output
before ranking. It makes no embedding calls, model calls for ranking, persistent
index or repository-wide scan. The source question is still synthesized using
the selected model.

The trace reports `ranked-excerpts` and `evidence.relevance` with chunk counts,
selected source line ranges, scores and matched-term counts. Scores are relative
relevance weights, not probabilities or factual confidence. Quoted question
arguments to `-p` or `--print` in CLI examples do not contribute to lexical
scores (the original source text and line ranges are preserved); the trace
reports `ignoredPromptExamples` when present. The ranker scans
at most a 500,000-character prefix of the retrieved source; if no lexical match
is found or no chunk fits, Forge falls back to raw or clipped prefix evidence
with a reason in the trace. Unselected text is not evidence of absence.

Whole-document summaries and checklist action plans retain their previous
selection behavior. This is a lexical retrieval foundation, not semantic
embedding search, and the initial question router expects an explicit named
source.

## Response verification

For an explicit checklist action plan in the general profile, Forge asks the
model to cite each unchecked source line (for example, `1. [L12] Action`).
After the response, a deterministic verifier checks numbered action references
against the exact checklist index selected for the model request, including
after context compaction. It reports missing items, omitted evidence, references
to unknown or unselected lines, duplicate references, malformed or unreferenced
actions, source ordering and the provider's stop reason. It also flags actions
that share no nontrivial words with their cited checklist item; this is a weak
lexical warning, not a semantic entailment check, and may flag valid paraphrases.

JSON/stream-JSON final results and the SDK include a `verification` report when
applicable; stream-JSON also emits `response.verified`. Text mode prints a
warning for incomplete verification and reports all metadata with
`--trace-context`. This report contains line references and counts rather than
source text. No second model request is made. A failed reference check is
advisory (the answer is preserved); an incomplete verified plan is not cached
as a plan for build mode. Existing output-limit failures still exit with code 1.

The `coverageScore` is **reference coverage, not semantic accuracy**. Valid
citations do not prove an action is correct or includes every subrequirement.
Other tasks do not receive a checklist verification report.

## Exit codes

| Code | Meaning |
|---|---|
| 0 | Success |
| 1 | Runtime error (LLM unreachable, tool loop failure, etc.) |
| 2 | Bad usage (empty prompt, unknown option, invalid format) |

## Examples

```bash
# Ask a question about the repo
forge -p "Where is the permission check implemented?"

# Fix something unattended, then read the JSON result
forge -p "Fix the failing type errors" --yes --output-format json | jq -r .result

# Read-only review in CI
git diff origin/main | forge -p "Review for bugs" --plan

# Fail a CI step if Forge errors
forge -p "Update the changelog" --yes || exit 1

# Use a different model
forge -p "Summarize README.md" --model qwen3:8b
```

## SDK

Import Forge as a library (consumers need `tsx` or another TS loader):

```ts
import { runForge } from "forge";

const { result, sessionId, tools, usage } = await runForge({
  prompt: "Summarize src/index.ts",
  plan: true,           // read-only
  maxTurns: 6,
  // yes: true,         // allow writes
  // resume: sessionId, // follow-up turn
  // persist: false,    // don't save the session
  // onEvent: (e) => {} // stream events
});
```

## Evals

`npm run eval` runs a small suite through headless mode against fixture projects and reports pass/fail (needs a live LLM). Filter with `npm run eval -- --filter rename`, add `--json` for machine-readable output, or `--out results.json` to save results (a baseline is in `docs/eval-baseline.json`). Tasks live in `src/eval/run.ts`.

## Knowledge graph (graphify)

If the [graphify](https://github.com/Graphify-Labs/graphify) CLI is installed and `graphify-out/graph.json` exists in the project, Forge adds a read-only `graph_query` tool (`query`, `explain`, `path`) so the model can answer "how does X connect to Y" with file and line citations. Build or refresh the graph with `graphify update .` (code only, no LLM needed). Without a graph the tool is not offered.

### Long-running local model requests

`--max-turns` caps model iterations after context calibration (including the final response). Forge reports model waiting/streaming progress every 15 seconds to stderr, or as `model.progress` events with `--output-format stream-json`. JSON stdout stays machine-readable. `FORGE_MODEL_DEADLINE_MS` limits each model iteration including stream consumption (default 600000 ms); it is separate from the provider connection timeout (`LLM_TIMEOUT_MS`). A deadline cancels the request and returns an error rather than reporting a partial answer as success. It is not a wall-clock cap on the entire workflow or external tools.


## Inference telemetry

Headless model progress distinguishes waiting for the first stream chunk,
receiving chunks, and stream idle (no chunk for 30 seconds). Idle is informational;
only the existing model deadline or cancellation aborts a request.
The final JSON result includes `model_metrics` per model iteration, including on
errors. Stream-JSON also emits `model.progress` and `model.finished` events;
the SDK exposes `modelMetrics` and the same events via `onEvent`.
Metrics include wall-clock elapsed time, time to first chunk and first visible
content, ages of the last chunk/content, chunk count, visible content characters,
maximum observed gap between chunks, outcome, finish reason, and provider token
counts when supplied. A context retry shares the same iteration deadline and
metrics. No response text, tool arguments, or hidden reasoning is logged in these
metrics. A chunk is not a token; these measurements cannot distinguish model
loading, prompt evaluation, transport delay, hardware contention, or sleep.

## Automatic local documentation discovery (general profile)

Example: `forge --profile general -p "How does Forge enforce command permissions?" --trace-context --output-format json`.

Single questions explicitly about Forge or this project/repository/codebase use
the permission-aware file registry before synthesis. Discovery considers the
bounded `list_files` result, ranks visible text-document paths (prioritizing
topic matches and docs), reads up to eight documents of at most 128 KiB each,
then selects at most three using matched query-term coverage and shared-corpus
BM25 excerpt scores. Candidate chunks from all successfully read documents
contribute document-frequency and average-length statistics; scores are comparable
within the same bounded scan. Filename priority breaks score ties, rather than
overriding stronger content matches. Single-term matches are excluded when stronger multi-term matches exist. Oversized documents are skipped; rejected reads stop discovery.
Only selected redacted excerpts enter the model context. Trace route
`project-question` includes discovery counts, ignored question-example counts and selected paths and scores,
including when no evidence is found. `discovery.ranking` reports `bm25-corpus-v1`,
the number of documents, chunks and matched chunks. Named-source questions keep
`bm25-heading-v1` (single-source statistics). No extra inference call is used for
retrieval. No match returns an explicit lack-of-evidence message, not a guess.

This is a bounded documentation search, not a full code audit; generic questions
and compound requests keep the normal agent route. Scores are heuristic and
lexical matches do not guarantee semantic relevance or correctness.

## Optional persistent lexical index (experimental)

Enable with `FORGE_INDEX=1 forge --profile general -p "How does Forge enforce command permissions?" --trace-context --output-format json`.
Run a second project question with the same context budget to observe warm
hits in `context_trace[].discovery.index` (`mode`, `hits`, `misses`, `stored`,
`notStored`). Index entries contain hashes of token identities, term frequencies,
heading token hashes, chunk lengths, and content fingerprints, not source
excerpts, filenames, raw query text or embeddings. They are stored in a
per-working-directory SQLite cache under `FORGE_HOME/index/` (default
`~/.forge/index/`). Hashed lexical data may still reveal information via
dictionary guessing; it is not encryption. The feature is opt-in and disabled
when redaction is off. Clear the cache by removing the index directory when
Forge is not running (only this derived cache, not saved sessions).

Every candidate still goes through the existing list/read registry, including
permissions, hooks, bounded reads and redaction. Current redacted content and
chunk-size fingerprints permit reuse across queries while changed content is
reindexed. Deleted/rejected files are not used as evidence. Actual excerpt text
and source lines are assembled from current authorized file content, never
from the cache. Up to 64 entries per working directory are kept, each with a
1 MiB serialized payload cap; older derived entries are evicted. This bounds
logical payloads, not SQLite file allocation. A new indexing schema uses a
new fingerprint. Missing SQLite support (e.g. early Node 22), inaccessible
or corrupt databases, and cache failures fall back to ordinary ranking.
No dependency, background indexing, embedding requests or extra model calls
are required. This stage reuses term statistics, not document reads or model
outputs; it does not promise faster local inference.
