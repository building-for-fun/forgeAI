# Changelog

This project uses versioned, tag-based releases. Minor versions introduce
substantial capabilities while patch versions fix defects or refine existing behavior.
Versions below are release checkpoints, not a promise of a particular schedule.

## [0.3.0] — Intelligent context engine

### Added
- Heading-aware local BM25 ranking with selected line ranges, lexical scores,
  bounded excerpt budgets and traceable no-match fallbacks.
- Focused questions about a named source and automatic project-question
  documentation discovery through permission-aware tools. Discovery examines
  up to eight text documents (128 KiB each) and selects up to three; irrelevant
  sources do not enter the synthesis request.
- Metadata-only context discovery traces and inference metrics in headless
  output and SDK events, including first chunk and visible-content latency,
  idle detection, provider usage and cancellation/deadline outcomes.
- Optional byte-limited file reads for bounded discovery.

### Fixed
- Exclude quoted CLI example questions from lexical scoring while preserving
  original excerpts and source line references.
- Report insufficient evidence rather than guessing when discovery finds no
  lexical matches; respect tool allowlists and rejected reads.
- Keep project-question synthesis focused on selected evidence with concise
  source citations and explicit evidence limitations.

### Limitations
- Document-only lexical discovery is bounded and not exhaustive; no embedding
  retrieval, persistent index or implementation-wide code audit yet.
- Citation and checklist coverage are not semantic or factual verification.
  Models may still misinterpret evidence.
- Local inference latency depends on model, hardware and runtime conditions.

## [0.2.0] — General runtime and context foundations

### Added
- General-purpose profile alongside the original coding profile across CLI, SDK
  and interactive sessions, with profile-scoped tools and saved sessions.
- Bounded read-only source analysis for explicit document and checklist requests.
- Evidence-aware context selection with checklist coverage, source references and
  truncation metadata.
- Opt-in headless context tracing with `--trace-context`.
- Deterministic checklist response verification in headless and SDK results;
  reports reference coverage and lightweight lexical checks without another model call.

### Fixed
- Enforce the advertised per-iteration tool allowlist.
- Honor explicit iteration caps and model response deadlines.
- Report provider output-limit truncation instead of treating partial output as
  success; do not execute incomplete tool calls.
- Preserve all available open checklist items when the selected index fits.

### Limitations
- Source routing is conservative; arbitrary semantic retrieval and embeddings
  are not included.
- Reference coverage is not semantic or factual verification.
- Performance depends on local hardware, model and context configuration.

## [0.1.0] — Initial release

- Original local-first agentic coding CLI, SDK, model-provider and tool integrations.
- Tag-based package distribution and CI validation.

## Release cadence

- Use a patch release (e.g. `0.2.1`) for compatible fixes.
- Use a new minor release (e.g. `0.3.0`) for a validated capability milestone.
- Commit the manifest and lockfile version together; add release notes here.
- Merge to main, wait for CI, then push the matching immutable `v<version>` tag.
- GitHub Packages and GitHub Releases are the automated distribution destinations;
  npmjs publishing remains disabled. See [release instructions](docs/releasing.md).
