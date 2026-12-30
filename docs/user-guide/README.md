# Forge user guide

[Documentation home](../README.md) · [Project home](../../Readme.md)

This section focuses on installing, configuring and using Forge. For architecture,
developer integration and maintainer material, use the [central documentation hub](../README.md).

## Getting started

- [Installation and first run](getting-started.md) — requirements, source and packaged installation, model setup, troubleshooting and uninstalling.

## Using Forge

- [Using Forge](usage.md) — coding and general profiles, interactive workflow, session controls, attachments and context diagnostics.
- [Headless CLI](../headless.md) — non-interactive use, scripts, CI and machine-readable output.

## Configuration and safety

- [Configuration and models](model-configuration.md) — environment variables, context windows, Ollama, hosted endpoints and model selection.
- [Safety and permissions](../safety.md) — rules, approvals, project trust, OS sandboxing and audit logs.
- [Skills, tools and integrations](integrations.md) — skills, subagents, MCP, LSP, Git, hooks and custom commands.

## Context and retrieval

- [Retrieval evaluation](../retrieval-evaluation.md) — lexical evidence ranking, metrics and reproducible fixture benchmarks.
- [Query decomposition and adaptive retrieval](../query-decomposition.md) — multi-facet retrieval, bounded fallback and traces.
- [Experimental semantic retrieval](../semantic-retrieval.md) — local embeddings, semantic fallback, grounding, cache and calibration.
- [Retrieval holdout](../retrieval-holdout.md) — separate evaluation corpus, baseline and known retrieval limitations.
- [Retrieval validation](../retrieval-validation.md) — frozen validation corpus, methodology and limitations.
- [Context tracing](usage.md#context-diagnostics) — inspecting retrieved evidence in real Forge sessions.

For in-process application integration, see the [current TypeScript SDK](../sdk.md). This page remains the user-focused entry point for existing links. The
[documentation strategy](../documentation-strategy.md) explains how the wider
documentation set is classified and maintained.
