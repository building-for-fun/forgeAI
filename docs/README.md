# Forge documentation

[Project home](../Readme.md) · [Changelog](../CHANGELOG.md) · [Releases](https://github.com/building-for-fun/forgeAI/releases)

This is the central index for Forge documentation. The Markdown in this repository is the canonical source and can be read directly on GitHub or in a checkout.

For the documentation principles, page types and maintenance rules, see the [documentation strategy](documentation-strategy.md).

## Learn Forge

### Tutorial

- [Getting started](user-guide/getting-started.md) — requirements, installation, model setup, first session and troubleshooting.

### How-to guides

- [Using Forge](user-guide/usage.md) — profiles, interactive workflow, attachments, session controls and context diagnostics.
- [Configuration and models](user-guide/model-configuration.md) — local and hosted providers, environment settings and context sizing.
- [Skills, tools and integrations](user-guide/integrations.md) — skills, custom agents, MCP, LSP, hooks, commands and Git tools.
- [Safety and permissions](safety.md) — trust, rules, approvals, sandboxing and audit logs.
- [Headless CLI](headless.md) — non-interactive use, scripting, CI, output formats and context tracing.

## Build with Forge

- [Core concepts](core-concepts.md) — the vocabulary and mental model for runtime, workspace, sessions, turns, capabilities, policy and events.
- [Current TypeScript SDK](sdk.md) — the implemented `runForge()` and `createAgentSession()` APIs, options, results, events and current limitations.
- [Proposed Core architecture](core-architecture.md) — target runtime, session, isolation and public API boundaries; describes intended direction, not current implementation.
- [Comparison and roadmap notes](comparison-and-roadmap.md) — dated project assessment and historical planning context.

The SDK guide documents the current v0.7.0 implementation. It distinguishes that in-process API from the proposed, not-yet-implemented multi-runtime Core contract.

## Understand the engineering

- [Agent intelligence](agent-intelligence.md) — general-agent evaluation approach, experimental policies, results and limitations.
- [Retrieval evaluation](retrieval-evaluation.md) — ranking metrics and reproducible fixture benchmarks.
- [Query decomposition](query-decomposition.md) — multi-facet retrieval and bounded fallback.
- [Semantic retrieval](semantic-retrieval.md) — experimental local embeddings, grounding and calibration.
- [Retrieval holdout](retrieval-holdout.md) — separate evaluation corpus, baseline and known limitations.
- [Retrieval validation](retrieval-validation.md) — frozen validation methodology and results.

Machine-readable baselines are kept beside the engineering documents in `docs/`.

## Contribute and maintain Forge

- [Development instructions](../AGENTS.md) — repository layout, commands, conventions and release-note expectations.
- [Core migration baseline](core-migration-baseline.md) — current shared-state inventory, persistence compatibility and existing regression coverage.
- [Development backlog](todo.md) — current implementation work; not a specification of shipped behavior.
- [Releasing Forge](releasing.md) — versioning, package publishing and release procedure.
- [Desktop distribution notes](desktop-distribution.md) — Desktop preview packaging and distribution work.
- [Documentation strategy](documentation-strategy.md) — how to organize, write, review and maintain docs.

## Where to start

- New to Forge? Start with [Getting started](user-guide/getting-started.md).
- Using Forge already? See [Using Forge](user-guide/usage.md).
- Integrating Forge into an application? Start with the [current TypeScript SDK](sdk.md); use [Core concepts](core-concepts.md) for the shared vocabulary and the [proposed Core architecture](core-architecture.md) for target boundaries.
- Contributing code? Read [AGENTS.md](../AGENTS.md) and the [development backlog](todo.md).

The documentation set follows [Diátaxis](documentation-strategy.md#2-use-diataxis-to-choose-the-kind-of-content) as a practical guide. Some current pages combine how-to and reference material; they will be separated when doing so improves clarity and the underlying interfaces are stable.
