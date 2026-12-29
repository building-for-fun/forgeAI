# Forge TODO (priority order)

Goal: reach parity with Claude Code / Copilot CLI. Source of the analysis: `docs/comparison-and-roadmap.md`.
Legend: `[x]` done, `[ ]` open. Update this file as work lands.

## P1 — Reliability with small models (biggest gap)

- [x] Eval suite (`npm run eval`, `src/eval/run.ts`) — 6 tasks, pass/fail on resulting files; `--filter <name>` selects tasks, `--runs N` repeats each and reports pass rates
- [x] Verify loop: run diagnostics after edits and feed errors back (`src/session/verify.ts`, `FORGE_VERIFY=0` disables)
- [x] Evals grown to 15 tasks; baseline in `docs/eval-baseline.json` (`npm run eval -- --out file`); `edit-package-json`, `rename-across-files` and `extract-constant` are flaky on forge-fast
- [ ] Grow evals to 20+ (add-a-tool, larger multi-file refactors); run each task N times to measure flakiness; baseline per model
- [x] Verify loop also runs the project's tests (`npm test`, `go test`, pytest) after type checks pass; trusted projects only; `FORGE_VERIFY_TESTS=0` disables
- [ ] Grammar/schema-constrained tool calls (extend `src/session/text-tool-call.ts` fallback)
- [x] Repo map: `src/repomap/` (regex symbol extraction for TS/JS/Python/Go/Rust, import-ranked), ~2k-char map injected into the system prompt plus a `repo_map` tool (query/path)
- [x] Graphify interop: read-only `graph_query` tool (`src/graph/`, `src/tools/graph/`) wraps `graphify query|explain|path`; advertised only when `graphify-out/graph.json` and the CLI exist; build with `graphify update .`
- [ ] Graphify: eval task that needs the graph; an in-Forge `/graph` command to build/update it (needs a write-tool preview); fall back to reading graph.json directly when the CLI is missing
- [ ] Verify loop for plain JS (no tsconfig): catch ReferenceError/missing imports (e.g. `extract-constant` failures) with a syntax/lint check
- [ ] Repo map: tree-sitter parsing, Python/Go import edges, personalize ranking to files mentioned in the prompt

- [x] Experimental adaptive retrieval: decomposition, guarded fusion, evidence coverage trace and guarded recovery; frozen synthetic validation documented in `docs/retrieval-validation.md` (all opt-in).
- [ ] Validate Desktop trust/untrust against shared CLI trust records on all supported platforms, including nested Git folders, stale scope and permission-mode switches in resumed chats.
- [ ] Validate Desktop permission modes on macOS, Windows and Linux: review/deny/timeout/stop, explicit permission rules, Auto in trusted versus untrusted workspaces, and file changes in a disposable checkout. Add a changes/diff history, undo and explicitly permission-gated command execution later.
- [ ] Validate desktop conversation quality on fresh and resumed chats: direct answer format, named and multi-source routing, unsupported claims, time to first chunk, per-call versus total token usage; compare same model and prompt with CLI and provider. Avoid treating sequential chats as independent latency benchmarks.
- [ ] Support structural citation auditing for explicitly requested Markdown tables without replacing the requested table with bullets.
- [ ] Evaluate end-to-end answer quality and citation support on representative real-project tasks, including unsupported claims, ambiguous questions, and permission denial; report retrieval vs generation failures, latency and resource use.
- [ ] Improve evidence sufficiency beyond concept/anchor overlap and cosine similarity; validate against another frozen corpus before considering default promotion. Keep the inspected gallery corpus as a regression suite. Do not tune its score and report it as unseen validation.

- [x] General-agent synthetic end-to-end baseline runner (`npm run eval -- --suite general`): read-only fixture checks and model/tool metrics; maintainer live baseline 7/7 (one run). See `docs/agent-intelligence.md`.
- [x] First opt-in task-planning policy: direct-answer route for narrow self-contained calculations and explicit no-tool requests; trace and offline tests.
- [x] Opt-in direct-answer live regression 7/7; prompt tokens 903 → 417 for the direct-answer task, no extra model calls.
- [x] Experimental selected-evidence citation audit for named-source and project questions; structural diagnostics, no semantic guarantee or automatic retry.
- [x] First live citation audit: 7/7 task checks, two incomplete answerable citation reports and one abstention-only; accept numeric range syntax and add opt-in bounded discovery expansion for weak initial coverage.
- [x] Live revalidation: 7/7 task checks, both answerable citation audits checked, one abstention-only; real-project discovery expanded to 20 reads with four valid references.
- [x] First opt-in read-tool recovery: canonical JSON repeat detection and two-stalled-batch early wrap-up, with mock-provider tests and trace.
- [x] Live recovery observation: 2/2 offline tests and one exact search with empty-search telemetry; model stopped naturally, no forced final.
- [x] Add a separate six-case representative general-validation suite with real documentation, synthetic non-code tasks and stricter optional citation checks.
- [x] First representative live run: 1/6; diagnose source routing, weak discovery coverage and citation formatting. Add offline regression replay and opt-in diagnostic answers.
- [x] Representative live rerun: 77/77 offline, 6/6 under original judge; manual review revealed conditional sandbox and manual-release false passes. Add negative regression fixtures and tighten scoped checks.
- [x] Targeted live revalidation with revised conditional checks: both sandbox and manual release cases passed (2/2; seven valid citation references). Original 6/6 remains a prior-judge result.
- [ ] Validate broader tool recovery, repeated live tasks, fresh corpora and claim-level evidence sufficiency before changing defaults.

## P2 — Headless / SDK / CI

- [x] `forge -p` with `--output-format text|json|stream-json`, `--yes`, `--plan`, `--allowed-tools`, `--model` (`docs/headless.md`)
- [x] Offline test runner (`npm test`) and GitHub Actions CI (typecheck + tests)
- [ ] Migrate `src/test/*.ts` to vitest (deferred: the standalone scripts + `npm test` runner already skip live-LLM tests)
- [x] Headless: `--max-turns`, `--append-system-prompt`, `--resume <id>`, `-c`, `--cwd`
- [x] Programmatic SDK export (`src/sdk.ts`, `runForge`)
- [x] Fix stale docs (`dev:tui` mentions in `.github/copilot-instructions.md`)

## P3 — Safety

- [x] Allow/ask/deny rules in settings, e.g. `Bash(npm test:*)`, `Edit(src/**)` + built-in guardrails (`docs/safety.md`)
- [x] OS-level sandbox: macOS `sandbox-exec` and Linux bubblewrap (commands, background jobs, tests, diagnostics); `FORGE_SANDBOX_REQUIRED=1` fails closed
- [x] Hooks and stdio MCP servers run in the sandbox (per-entry `"sandbox": false` opts out)
- [x] Audit log labels headless `--yes` approvals as `yolo`
- [ ] Windows sandbox
- [x] Audit log of write-class calls (`~/.forge/audit/*.jsonl`)
- [x] `/audit` TUI command and `forge audit` viewer
- [x] `forge rules` (list/add/rm/check) and `/rules`

## P4 — UX parity

- [x] Colored diff in the approval prompt; press `E` to edit a proposed command (re-checked against rules/hooks and shown again before it runs)
- [x] `@file` picker ranks recently changed files first; `!cmd` shell passthrough (sandboxed, deny rules + audit apply, output shared with the model)
- [x] `/rewind [n] [code|chat|both]`: per-prompt checkpoints restoring files and/or conversation
- [ ] Prompt history search, vim keybindings
- [x] Status line: model and mode, context and tokens, git branch with changed-file count, trust/YOLO/sandbox badges (cost skipped: local models are free)
- [ ] `web_search` tool (only `web_fetch` exists)

## P5 — Agent capabilities

- [x] Parallel read-only subagents (`run_agents`, `FORGE_MAX_PARALLEL`; default fits free memory for local models, 4 for remote; `run_writers` runs editing agents in git worktrees and merges their branches; `run_agent` stays sequential)
- [x] LSP client (read-only `lsp` tool: definition, references, hover, symbols, workspace symbols; auto-detected servers, sandboxed)
- [x] LSP rename as an approved write tool (`lsp_rename`)
- [ ] Push diagnostics from the language server
- [ ] Background tasks that run alongside a user prompt
- [ ] Plugin/marketplace format bundling skills, agents, commands, hooks, MCP servers

## P6 — Distribution

- [x] Fallback readline UI (`forge --repl`, automatic on Node < 26): streaming, approvals with colored diffs and command editing, plan/build, undo/diff, sessions, `@file` attach
- [ ] Publish to npm (`npx forge`)
- [x] `forge doctor` / `/doctor` (Node, model server, config, sandbox, tools, MCP, project)
- [ ] Auto-update

## P7 — Documentation (deferred)

The documentation hub is sufficient for now; prioritize the context engine before
building or deploying a separate website. Keep new feature guides and changelog
entries up to date as part of normal development.

- [x] Slim project README and create the Markdown documentation hub (`docs/user-guide/README.md`)
- [ ] Build a static documentation website from the Markdown guides (evaluate Astro Starlight); add sidebar navigation, search and mobile-friendly layouts
- [ ] Add a documentation-only CI build and deployment workflow with link validation
- [ ] Set up a dedicated documentation domain
- [ ] Introduce versioned documentation, a CLI/SDK API reference and end-to-end tutorials

## Already shipped (initial feature set)

- [x] Plan/build modes, permission + trust model, `/diff`, `/undo`
- [x] Session persistence (`/sessions`, `/resume`, `--continue`), `/compact`
- [x] Skills and custom subagents; AGENTS.md/CLAUDE.md instructions and `/init`
- [x] TUI: streaming, live todo checklist, themes; image input; SSRF-guarded `web_fetch`
- [x] MCP client, hooks, user slash commands, multi-provider + model picker
- [x] `glob_files`, `multi_edit_file`, background shells, diagnostics tool
- [x] Git write ops (`git_commit`, `git_branch`, `git_push`) and `gh` integration

## Desktop milestone (v0.8.0)

- [x] Add a separate Tauri source preview with native workspace picker, read-tool chat, streaming events, model/profile controls and context inspector.
- [x] Add separate path-filtered desktop CI (macOS, Windows, Linux) with frontend checks and native bridge compilation/tests; does not run during CLI package releases.
- [x] Add development-only prerequisite doctor and guard chat submission until event subscription is ready.
- [x] Maintainer confirmed initial native macOS window launch; previous desktop CI passed.
- [x] Add offline safe Markdown subset, basic code coloring and copy controls for chat responses.
- [x] Add desktop installed-model dropdown and refresh, tool-free chat option and live model timing.
- [ ] Benchmark real local chat and workspace question latency by model, context size and mode; validate picker and live timing on native platforms.
- [ ] Validate native dev launch, cancellation and sessions on all three platforms; commit resolved lockfiles.
- [ ] Add persisted history UI after validating live read-only chat and session resume.
- [ ] Add interactive write approvals and extensible action surfaces.
- [ ] Package versioned standalone Forge runtime and native installers; sign, checksum and publish platform release assets.
- [ ] Add guided Ollama setup and hardware-aware model selection in the GUI; do not require users to install language toolchains.
- [ ] Add a Homebrew cask through a Building For Fun tap when real signed macOS DMGs exist. See docs/desktop-distribution.md.
