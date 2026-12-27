# Forge documentation

[Project home](../../Readme.md) · [Changelog](../../CHANGELOG.md) · [Releases](https://github.com/building-for-fun/forgeAI/releases)

Learn how to install, configure, use and extend the local-first Forge runtime.
These Markdown pages are the canonical documentation; they can be read directly
on GitHub or in a checkout without running a documentation server.

## Getting started

- [Installation and first run](getting-started.md) — requirements, source and packaged installation, model setup, troubleshooting and uninstalling.
- [Using Forge](usage.md) — coding and general profiles, interactive workflow, session controls, attachments and context diagnostics.

## Configuration

- [Configuration and models](model-configuration.md) — environment variables, context windows, Ollama, hosted endpoints and model selection.
- [Safety and permissions](../safety.md) — rules, approvals, project trust, OS sandboxing and audit logs.

## Extending Forge

- [Skills, tools and integrations](integrations.md) — skills, subagents, MCP, LSP, Git, hooks and custom commands.
- [Headless mode and SDK](../headless.md) — non-interactive usage, scripts, CI and programmatic integration.

## Context and retrieval

- [Retrieval evaluation](../retrieval-evaluation.md) — lexical evidence ranking, metrics and reproducible fixture benchmarks.
- [Query decomposition and adaptive retrieval](../query-decomposition.md) — multi-facet retrieval, bounded fallback and traces.
- [Experimental semantic retrieval](../semantic-retrieval.md) — local embeddings, semantic fallback, grounding, cache and calibration.
- [Retrieval holdout](../retrieval-holdout.md) — separate evaluation corpus, baseline and known retrieval limitations.
- [Context tracing](usage.md#context-diagnostics) — inspecting retrieved evidence in real Forge sessions.

## Development and releases

- [Comparison and roadmap](../comparison-and-roadmap.md) — historical feature comparison and implementation direction.
- [Development checklist](../todo.md) — outstanding work and priorities.
- [Releasing Forge](../releasing.md) — package publishing, versioning and release notes.
- [Changelog](../../CHANGELOG.md) — user-facing changes for each version.
- [Contributor instructions](../../AGENTS.md) — repository conventions and test commands.

## Maintaining the documentation

Add new pages here when adding capabilities. Keep the top-level README brief,
prefer relative links between pages and update the canonical page instead of
duplicating details. Existing filenames remain stable so old links still work.
A future static documentation site can use these Markdown pages and this
navigation hierarchy; no site generator or deployment is required today.
