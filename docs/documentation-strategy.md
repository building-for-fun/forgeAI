# Forge Documentation Strategy

**Status:** Working agreement  
**Scope:** Repository Markdown documentation and its future publishing workflow

This document defines how Forge documentation is organized, written, reviewed and maintained. The goal is to make documentation useful to readers without letting it drift from the implementation.

The repository's Markdown files are the canonical source. A documentation website may publish them later, but a website is not a prerequisite for good documentation.

## 1. Audiences

Forge documentation serves four related audiences:

| Audience | What they need |
|---|---|
| Users | Install Forge, configure it, use its capabilities safely and troubleshoot problems. |
| Application builders | Integrate the runtime through supported SDK contracts and understand lifecycle, events and capabilities. |
| Contributors | Understand the codebase, local development workflow, tests and conventions. |
| Maintainers | Make architecture decisions, evaluate changes, manage releases and maintain project health. |

A page should make its intended audience and task clear. Avoid making a user follow internal implementation notes to complete an ordinary task.

## 2. Use Diátaxis to choose the kind of content

Diátaxis is a framework for distinguishing four documentation needs. It is a guide for deciding what a page should do, not a requirement to create four folders or split every existing page immediately.

| Type | Reader's question | Forge examples |
|---|---|---|
| **Tutorial** | How do I learn this? | Install Forge and complete a first session; build a first SDK integration. |
| **How-to guide** | How do I accomplish this task? | Configure a provider, add an MCP server, run Forge in CI, configure permission rules. |
| **Reference** | What are the exact details? | CLI options, configuration variables, SDK signatures, event and tool contracts. |
| **Explanation** | Why is it designed this way? | Core architecture, runtime isolation, permission design, retrieval trade-offs. |

A page may contain more than one type while the documentation set is small. Keep the reader's task obvious, and split mixed pages when they become difficult to navigate or when an interface stabilizes enough to deserve a dedicated reference.

### Current content map

This is a practical classification of existing pages, not a claim that every page is already perfectly separated.

| Existing page | Primary role | Notes |
|---|---|---|
| `docs/user-guide/getting-started.md` | Tutorial | Installation and first session. |
| `docs/user-guide/usage.md` | How-to | Interactive workflows and common tasks. |
| `docs/user-guide/model-configuration.md` | How-to / reference | Configuration guidance and current settings. |
| `docs/user-guide/integrations.md` | How-to / reference | Skills, agents, MCP, LSP, hooks and tools. |
| `docs/safety.md` | Explanation / how-to / reference | Security model, rules, approvals and sandbox behavior. |
| `docs/headless.md` | How-to / reference | Headless CLI, output formats, context tracing and command-line examples. |
| `docs/sdk.md` | Reference / how-to | Current v0.7.0 TypeScript SDK surface, integration example, events and known limitations; distinguish it from the proposed Core API. |
| `docs/core-migration-baseline.md` | Maintainer reference | Initial Phase 0 snapshot of shared state, persistence compatibility, existing regression coverage and remaining characterization gaps. |
| `docs/core-concepts.md` | Explanation | Introduces the Core vocabulary and lifecycle; separates the current v0.7.0 SDK from the proposed target model. |
| `docs/core-architecture.md` | Explanation | Proposed target architecture; describes intended direction, not current implementation or a frozen API contract. |
| `docs/releasing.md` | Maintainer how-to | Release and package publishing procedure. |
| `docs/agent-intelligence.md` and retrieval documents | Explanation / engineering evidence | Experiments, methodology, limitations and measured results. |
| `docs/todo.md` | Project tracking | Working backlog, not a stable product specification. |
| `docs/comparison-and-roadmap.md` | Historical project context | Retain its assessment date; do not present it as a current capability matrix without revalidation. |

## 3. Organization principles

1. **Navigate by reader goal.** The central index should guide readers to tutorials, task guides, references, explanations and maintainer material.
2. **Keep one canonical explanation.** Link to the authoritative page instead of copying technical detail into multiple guides.
3. **Evolve the structure gradually.** Keep existing paths and anchors working. Move or rename pages only when there is a clear reader benefit and links can be preserved.
4. **Keep current and proposed behavior distinct.** Label experiments, previews, proposals, deprecated behavior and known limitations explicitly.
5. **Treat the CLI and SDK as product interfaces.** Their examples and references deserve the same care as user-facing features.

## 4. Sources of truth

Use the right source for each kind of information:

| Information | Source of truth |
|---|---|
| Behavior that currently ships | Implementation and tests; documentation explains the verified behavior. |
| Public CLI and SDK contracts | Exported interfaces, CLI parsing/help, tests and their reference documentation. |
| Configuration names and defaults | Runtime configuration implementation and `.env.sample`, reflected in the configuration guide. |
| Accepted architecture decisions | Merged architecture documentation and accepted Architecture Decision Records (ADRs). |
| User-visible release history | `CHANGELOG.md` and the corresponding GitHub release notes. |
| Remaining work and priorities | `docs/todo.md` and tracked issues; these do not override shipped behavior. |
| Experimental results | The relevant experiment/evaluation document and its recorded methodology. |

A design proposal or roadmap item does not make a feature available. When evidence is incomplete, say so rather than filling the gap with an assumption.

## 5. Documentation update rules

Update documentation in the same change as the behavior or interface it describes. Use this table to identify likely impacts:

| Change | Review or update |
|---|---|
| User-visible feature or workflow | Relevant tutorial/how-to page and `CHANGELOG.md`. |
| CLI command, flag or output contract | CLI usage and reference examples; `--help` should remain consistent. |
| Configuration variable, default or precedence | Configuration guide and `.env.sample`. |
| SDK export, option, lifecycle method or event | SDK guide/reference and a working integration example. |
| Tool, integration or capability policy | Integrations guide and safety documentation where permissions are affected. |
| Permission, trust, approval or sandbox behavior | Safety guide and the relevant explanation/reference. |
| Architecture boundary or important design choice | Architecture documentation; add an ADR when the decision has meaningful alternatives or long-term consequences. |
| Experimental capability or evaluation | Experiment documentation with setup, fixture/corpus, model, date, results and limitations. |

### Page-writing conventions

- Start with a clear title and a short statement of what the reader will learn or do.
- State prerequisites before procedural steps.
- Prefer one task per how-to guide and a clear sequence of steps.
- For reference pages, document exact names, types, defaults, precedence, errors and compatibility where known.
- Explain the reason and trade-offs in explanation pages; do not turn them into step-by-step tutorials.
- Use runnable commands and realistic examples. Check paths, flags, defaults and expected output against the current implementation.
- Use placeholders for credentials and never include real tokens, secrets or personal data.
- Prefer relative links between repository documents and preserve stable paths and useful heading anchors.
- Use Mermaid for architecture, lifecycle, sequence and workflow diagrams where a diagram improves understanding.
- Mark experimental, preview, proposed or deprecated behavior near the beginning of the relevant page. Include limitations alongside results.

## 6. Pull request review checklist

For a change that affects documentation, consider:

- [ ] Is the intended reader and documentation type clear?
- [ ] Is the canonical page updated rather than duplicating an explanation?
- [ ] Do the described behavior, names, defaults and examples match the implementation?
- [ ] Are experimental, proposed and unavailable capabilities labelled accurately?
- [ ] Are relevant navigation pages, links and anchors updated?
- [ ] Is `CHANGELOG.md` updated when the change is user-visible?
- [ ] Are limitations and validation evidence stated without overstating results?

Not every item applies to every change. A documentation-only correction does not need a product changelog entry.

## 7. Validation and publishing

Markdown remains readable directly in a repository checkout and on GitHub. Documentation changes should be reviewable without a running documentation server.

The first validation step is to review changed links, anchors, code examples and navigation manually. Add automated checks incrementally:

1. Validate relative links and local heading anchors.
2. Build/validate the documentation navigation and Markdown rendering.
3. Check high-value CLI, configuration and SDK examples against supported interfaces.
4. Consider publishing the same Markdown through a static documentation site once the information architecture and content are stable.

Do not introduce a website, dedicated domain or versioned documentation as a substitute for maintaining accurate source pages.

The default documentation describes the current development line. Use the changelog for release history. Introduce versioned documentation only when multiple supported releases need separate, maintained documentation or when a compatibility policy requires it.

## 8. Incremental adoption

Apply this strategy to new and changed documentation first. Improve existing pages when they are touched, rather than starting a broad rewrite or moving every file at once.

A sensible sequence is: establish navigation and conventions; align the project narrative; separate stable SDK/CLI references as the contracts mature; then add automated documentation checks and evaluate website publishing.
