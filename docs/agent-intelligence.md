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
Other baseline routes should remain unchanged. Live comparison pending.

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
