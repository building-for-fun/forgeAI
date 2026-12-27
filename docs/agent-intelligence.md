# Agent Intelligence — v0.7.0 development milestone

The v0.6.0 adaptive retrieval experiments remain opt-in. The next objective is
to improve **observable task success**, not optimize the previous retrieval
fixture scores. No runtime or default settings change in this first increment.

## Phase 1: establish an end-to-end baseline

Reuse the existing coding evaluation runner and add a general-purpose suite.
Unlike retrieval-only evaluations, these tasks invoke the actual CLI agent,
including routing, tool execution, context assembly and answer generation.

| Task | Checks |
|---|---|
| named-source | Read source, correct retention value, filename citation, intended route |
| project-discovery | Discover and read project docs, value and citation |
| compare-sources | Both values and citations, mention policy change |
| unsupported-detail | Explicitly acknowledge missing evidence rather than claim a requirement |
| open-checklist | Existing structural checklist verification plus expected open tasks |
| unavailable-read | Disclose missing read capability without tools, model calls or fabricated fixture reference |
| direct-answer | Correct arithmetic, no unnecessary tools |

All tasks use independent temporary synthetic workspaces, a temporary Forge
home, the general profile, a read-only tool allowlist, no auto-approval or
trusted fixture grants, and a four-turn cap. The runner checks the fixture tree
for changes; this is an observation, not a replacement for runtime permissions
or an operating-system sandbox. It collects model-call events, token usage,
tool outcomes, elapsed wall time and context route metadata. Unknown token or
model-call telemetry is reported as null. The existing 15-case coding suite is
unchanged as the default; its existing approval/trust behavior is separate.

Run:

```bash
npm run eval -- --suite general --list
npm run eval -- --suite general --filter named-source
npm run eval -- --suite general --json
```

For reproducibility, set the desired local LLM configuration via environment
variables and record the full report. Each general task has a 600-second
subprocess timeout by default; use `--timeout-ms 900000` for slow hardware.
Use `--runs 3` for a repeated baseline and `--out baseline-general.json` to
save the results. This invokes the configured chat model (unless a request is
completed without it). The baseline does not require new embedding settings.

The checks are intentionally narrow, deterministic proxies. A filename
citation or a matched string is not proof of claim-level entailment. Missing
evidence is tested with a limited abstention expression. The fixtures are
synthetic, not a real-world or blind benchmark. Treat failures as diagnostics,
not a reason to hardcode task-specific answers. The live baseline below was collected by the maintainer.

## Live baseline (2026-12-28, maintainer report)

Forge v0.6.0, model reported as `forge-fast`, seven synthetic tasks, one full
run before enabling task planning. No failures, no truncation.

| Task | Pass | Seconds | Tools | Model calls | Prompt tokens | Completion tokens |
|---|---|---:|---:|---:|---:|---:|
| named-source | yes | 13.6 | 1 | 1 | 701 | 91 |
| project-discovery | yes | 15.8 | 3 | 1 | 708 | 78 |
| compare-sources | yes | 22.8 | 2 | 1 | 638 | 155 |
| unsupported-detail | yes | 14.3 | 1 | 1 | 646 | 76 |
| open-checklist | yes | 17.4 | 1 | 1 | 686 | 99 |
| unavailable-read | yes | 1.1 | 0 | 0 | 0 | 0 |
| direct-answer | yes | 10.2 | 0 | 1 | 903 | 3 |

A separate named-source smoke run also passed (35.4s). Latency is variable;
do not infer a causal speedup from a single before/after sample.

## Phase 2: experimental task planning (first increment)

`FORGE_TASK_PLANNING=1` enables a narrow, zero-extra-model-call planning
policy in the general build profile. Standalone numeric expressions and
single-line requests starting with an explicit no-tools directive use a
`direct-answer` route. No tools are offered or executed by the model loop;
the existing system prompt, context selection, permission checks, model and
turn limit remain in place. Attachments with images or tool restrictions,
approved plans, code/plan mode, ambiguous or compound calculations fall back.
The expression is still answered by the model, not evaluated by Forge.

The trace includes `taskPlan.kind` and `taskPlan.reason` so routing is
inspectable. No action is inferred from "reply with only the number" alone.
The rule is intentionally not a general intent classifier or a guarantee of
correctness. Hooks and model initialization still run as usual; this is
model-tool suppression, not a sandbox or a promise of zero filesystem reads.

Compare against the frozen seven cases:

```bash
FORGE_TASK_PLANNING=1 npm run eval -- --suite general --filter direct-answer
FORGE_TASK_PLANNING=1 npm run eval -- --suite general --json
```

Expected direct trace: `route: direct-answer`, reason
`self-contained-calculation`, no offered tools, one normal model call.
Other baseline routes should remain unchanged.

### Live comparison (maintainer report)

The opt-in full run passed 7/7; all six non-direct tasks retained identical
prompt token counts and tool counts. Direct-answer used 417 prompt tokens
instead of 903 (486 fewer, 53.8% reduction), three completion tokens, zero
tools, one model call. The complete run took 86.7s across tasks versus 95.2s
before. The direct task took 2.4s in the full run but 21.5s in a separate
smoke run (also 417 prompt tokens). Do not attribute speed differences to the
routing policy without repeated, controlled measurements.

## Phase 3: experimental selected-evidence citation audit

Set `FORGE_CITATION_VERIFY=1` to request a concise bullet answer with
`[docs/file.md:3]` or `[docs/file.md:3-5]` citations (also accepts L-prefixed bounds) in named-source
questions and project questions. The audit operates on the exact active-turn
tool messages retained in the final model request, not all retrieved files or
conversation history. It accepts references contained within one selected
ranked range or the known line count of an untrimmed raw source; it rejects
unknown files, gaps, invalid bounds, failed/denied reads and context-trimmed
results. Clipped unnumbered excerpts and merged ranked evidence without
range metadata cannot establish line coverage. Coordinates describe the
redacted evidence, not necessarily the original file if redaction changed
line counts.

Each nonempty line should be a bullet with one factual point and citations,
or a bullet beginning `Insufficient evidence:`. The report is diagnostic:

- `references-checked`: all factual lines have structurally valid citations.
- `incomplete`: missing/invalid citation, malformed line, empty answer or
  non-stop provider finish.
- `abstention-only`: the model produced only declared abstention bullets;
  this does not establish whether the answer was actually unavailable.

Headless JSON exposes `citation_verification`, SDK `citationVerification`,
and streaming emits `citations.verified`. The general evaluation includes
this metadata when present, without modifying the seven frozen task judges.
Existing checklist verification is unchanged. No additional model calls,
tools, retries, automatic rejection, new dependencies or default changes;
early exits without synthesis do not emit a citation audit. The answer is
unchanged by the audit. `semanticValidation: false` is deliberate: an
invented claim can cite a real line, and false abstention remains possible.

```bash
FORGE_TASK_PLANNING=1 FORGE_CITATION_VERIFY=1 \
npm run eval -- --suite general --json
```

### Live comparison (maintainer report)

The first live citation-enabled run passed the frozen task judge 7/7, but
both answerable audited tasks returned incomplete citation reports (zero
recognized references), and the unsupported-detail task returned
`abstention-only`. This is **not** a successful citation-verification
baseline. A real project question exposed two independent issues:

- Four answer bullets cited `[docs/headless.md:35-40]` (a range actually
  present in the selected evidence), but the parser expected literal L
  prefixes. The verifier now accepts either numeric or L-prefixed line
  ranges, with unchanged path and range checks; bare filenames are not
  sufficient. No change to the answer or semantic guarantee.
- The project had 20 eligible documents but only the first eight candidates
  were read; `docs/safety.md` was not among them. The selected sources all
  matched only one query term. Valid references to a weak source would
  still not establish that the full question was answered.

### Experimental bounded discovery expansion

Set `FORGE_DISCOVERY_EXPAND=1` to enable one coverage-gated expansion.
Read the original eight candidates first. If more eligible candidates were
listed and the best retained lexical passage matches fewer than two
distinct query terms (or one for a single-term question), read up to 24
candidates total. Then rank the full authorized scan as usual. The existing
128 KiB per-file cap, rejection handling, selected-source and context
budgets remain unchanged. No new tool types or model calls; extra local
reads and one lexical preview may add latency. The flag is off by default.

The trace records the initial coverage, trigger reason, extra reads, and
unread listed candidates. It is not an exhaustive repository search or an
evidence sufficiency test; listing can still be truncated, lexical overlap
can be misleading, and the expansion decision uses the whole query rather
than separate facets.

In a local diagnostic replay of the eight documents read in the maintainer
trace plus `docs/safety.md`, the original scan selected releasing,
headless and retrieval-evaluation docs; the expanded scan read nine and
selected only safety.md. This is an inspected subset, not unseen
validation or a fresh live LLM result.

```bash
FORGE_TASK_PLANNING=1 FORGE_CITATION_VERIFY=1 FORGE_DISCOVERY_EXPAND=1 \
npm start -- --profile general -p "How does Forge enforce command permissions?" --trace-context --output-format json

FORGE_TASK_PLANNING=1 FORGE_CITATION_VERIFY=1 FORGE_DISCOVERY_EXPAND=1 \
npm run eval -- --suite general --json
```

Live revalidation pending; inspect both task outcomes and citation reports.
Multiple-source comparison and claim-level entailment are follow-up work.

## Subsequent increments

1. Task understanding and planning: distinguish simple answers from multi-step
   work; keep permissions and explicit user constraints authoritative.
2. Evidence sufficiency and answer verification: distinguish missing evidence
   from generation errors; validate structured citation support and abstention.
3. Tool selection and recovery: measure unnecessary calls, repeated failures,
   and successful completion within the existing iteration and context limits.
4. Add representative real-project tasks and holdout evaluations before
   promoting experimental policies. Record latency, tokens, and model calls
   alongside correctness and denial behavior.

Keep all behavior-changing experiments opt-in until measured; avoid adding
mandatory model calls for simple requests.
