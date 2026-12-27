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
Read the original eight candidates first. The initial implementation expanded
when fewer than two distinct query terms matched (one for a single-term
question). The regression fix below also requires proportional coverage.
When triggered, read up to 24 candidates total and rank the full authorized
scan as usual. The existing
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

### Live revalidation (maintainer report)

With all three opt-in flags, the real-project question expanded from 8 to
20 document reads (12 additional reads, all successful). The selected
evidence was user-guide/usage.md and safety.md. Four factual bullets had
four valid range references, zero invalid or uncited lines, one declared
abstention and a normal provider stop. Prompt tokens increased from 2392 to
2608 (+216), completion tokens from 198 to 255; elapsed time was 106.4s
versus 69.2s in the previous run. The result is better sourced, not evidence
of a speedup: most elapsed time was in model inference and timing varies.

The seven frozen general tasks again passed 7/7. Both answerable audited
tasks had `references-checked` (one valid reference each); unsupported
detail had `abstention-only`; the other four tasks were outside audit
scope. This is structural validation only; the cited lines may not fully
support a bullet. For example, the answer said a sandbox is required by default and missing
sandbox blocks operations; the cited safety.md lines 78–84 say hooks and
stdio MCP are sandboxed by default, but fail when a sandbox is *required*
and unavailable, with per-entry opt-outs. Valid ranges did not detect this
conditional-scope error.

## Phase 4: experimental read-tool recovery

`FORGE_TOOL_RECOVERY=1` enables a conservative early-wrap-up policy for
ordinary general build turns with no images or approved plan. After two
consecutive model tool batches in which every call is a failed or empty
built-in read (read_file, list_files, search_files, glob_files), withdraw
model tools on the next iteration and ask for an honest final answer.
A successful read, a non-read operation or rejection resets the streak;
existing rejection handling and permission checks remain authoritative.
Truncated empty search results do not count as empty.

For these four read tools, normalize JSON key order and whitespace for
the existing repeat guard only. The actual arguments sent to the registry
do not change. No new retries, extra model calls, permission bypass,
write optimizations or deadline changes. A failed or blocked call remains
an error. This can end an exploratory task before another useful attempt;
it is opt-in and never claims the task was completed.

The context trace reports `toolRecovery` with stalled batch count, cumulative
failed read outcomes (including loop blocks), empty searches, loop-blocked
calls and whether the policy caused early wrap-up. The existing turn cap
still applies. Bounded prefetch routes and direct answers do not use this
policy. Run the deterministic fake-provider session test:

```bash
npm test -- tool-recovery
```

Then run a live exploratory prompt or the frozen suite as a regression
check. The seven original cases alone do not exercise a stalled agent loop.
Multiple-source comparison, claim-level entailment, broader tool recovery
and representative live task validation remain follow-up work.

### Live recovery observation (maintainer report)

Both offline recovery tests passed (2/2). A live exact-string search for
`QuantumSessionManager` returned no matches after one successful
`search_files` call. The model stopped naturally after two model calls
(3353 prompt tokens, 270 completion tokens, 66.5 seconds). The trace
reported one stalled batch and one empty search, with `forcedFinal: false`.
This confirms empty-search telemetry, not that forced wrap-up improved
live performance; the latter is exercised by the mock-provider test.

## Phase 5: representative release validation

The separate `general-validation` suite adds six end-to-end cases without
changing the frozen seven-task baseline:

| Case | Checks |
|---|---|
| forge-rule-precedence | Discover actual safety documentation; precedence and conditional project trust |
| forge-sandbox-required | Required vs ordinary unavailable sandbox behavior; reject the observed unconditional requirement |
| forge-release-trigger | Discover release documentation; tag push, manual run, no release from main alone |
| forge-headless-formats | Three distinct documented output formats |
| event-plan-comparison | Compare two fictional non-code event plans, preserving both values and sources |
| missing-identifier | Actual search tool use, explicit no-match answer, no fabricated source location, at most three model calls |

The four Forge questions use copies of a fixed allowlist of current public
repository documentation, not the user's home, secrets or full working tree.
The two remaining fixtures are synthetic. Each result contains a
`fixtureDigest` (hash of copied file content, paths and modes), so results
can be compared against the exact fixture snapshot; source documentation
can change between revisions. This is a representative regression suite
with inspected questions, not unseen holdout validation.

The general read-only allowlist and mutation checks still apply. When
`FORGE_CITATION_VERIFY=1`, the four audited documentation cases also require
`references-checked`; other cases retain their independent checks. Keyword
and pattern checks are approximate: they may miss unsupported claims or
reject valid paraphrases. Neither a passing report nor a valid citation
range establishes semantic entailment. No defaults have changed.

```bash
npm run eval -- --suite general-validation --list
FORGE_TASK_PLANNING=1 FORGE_CITATION_VERIFY=1 FORGE_DISCOVERY_EXPAND=1 FORGE_TOOL_RECOVERY=1 \
npm run eval -- --suite general-validation --json
```

Use `--filter` for targeted reruns and `--runs N` for flakiness. First live run (maintainer report, all four flags enabled): **1/6** in
432.8 seconds total. The missing-identifier task passed; three named-source
tasks missed their intended route, one discovery case omitted the safety
source, and the release case failed strict citation formatting (five valid
references, one uncited factual line and one malformed line). No full
answers were retained in that report, so routing failures are not evidence
that those answers were factually wrong.

### Regression fixes

With task planning enabled, recognize natural named-source question forms
and a comparison followed by a descriptive focus sentence. The same read
permission checks and bounded synthesis path apply; default routing is
unchanged. With discovery expansion enabled, require at least 60% of
distinct query terms in the best passage (and two when possible) before
stopping at the first eight documents. The first scan of the precedence
question matched two of nine terms; an offline replay expanded to twenty
documents and retained the authoritative rules and trust passage. This is
a lexical heuristic, not a proof of sufficient evidence. The offline
validation test now also checks the real task routes and selected evidence.

The citation prompt explicitly discourages trailing summaries and detached
references; the audit and strict evaluation checks are unchanged.
Use `--show-answers` with `--json` to retain raw general-task answers and
discovery metadata for diagnosis. This is opt-in; review output before
sharing if a provider produced sensitive content. The 1/6 baseline is not overwritten.

### Live revalidation and manual answer review

Maintainer reported typecheck and 77/77 offline tests passing, then **6/6**
under the original representative judge with all four flags enabled.
All four audited answers had checked reference ranges (13 valid citations,
zero invalid or uncited lines). Total elapsed time was 304.9s versus
432.8s previously; model calls fell from 14 to 7 and prompt tokens from
18,212 to 10,731. These are individual runs, not a speed guarantee. The
real-document fixtures changed as documentation evolved. The three
named-source cases now use one model call each; the permission discovery
expanded to 20 authorized reads and selected the safety source first.

Manual review found two clear false passes: the sandbox answer attached
the fallback to the wrong condition before giving the correct unset case,
and the release answer omitted manual dispatch against an existing tag while
claiming only tag push triggers it. The permission answer also omitted the
explicit allow override when describing the built-in ask for git push.
Valid ranges do not prove claims. These are limitations of generation and
the approximate judge, not missing runtime permission enforcement.

The regression judge now excludes explicit abstention lines from positive
condition checks, requires separate document-supported conditions for the
sandbox fallback, and checks positive manual dispatch against an existing
tag. The previously accepted sandbox and release answers are negative
fixtures. The citation prompt asks for conditions, exceptions and alternate
triggers explicitly and discourages irrelevant extras. These checks are
still heuristic and can reject valid paraphrases or miss semantic errors.
The original reported 6/6 is retained as a result under its prior judge,
not a new semantic pass. All runtime flags remain off by default.

### Targeted release revalidation (maintainer report)

Both revised cases passed independently on forge-fast with all four flags
(2/2):

| Case | Time | Model calls | Tool calls | Prompt tokens | Valid citations |
|---|---:|---:|---:|---:|---:|
| Sandbox required | 26.0s | 1 | 1 | 2,152 | 2 |
| Release trigger | 61.2s | 1 | 9 | 2,349 | 5 |

The sandbox response correctly distinguishes fail-closed from the unset
warning/fallback. The release response includes both stable tag push and
manual run against an existing tag, and correctly denies a main-only
release. It still includes redundant detail and wording that could be more
precise about the manual trigger. Both reports had zero invalid citations,
uncited factual lines, malformed lines, failed tools or truncation. The
reference audit remains structural, not a semantic judge.

Together with the earlier live 6/6 and 77/77 offline run, these targeted
results support releasing the opt-in agent improvements in v0.7.0. They do
not constitute a fresh six-case run under the revised judge or a
holdout/generalization result. Keep the experimental features opt-in; more
representative tasks, claim-level verification and repeated runs are
future work.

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
