# Forge: Comparison and Roadmap

Assessment date: 2026-11-25. Based on a read of the repo (~8.5k lines of TypeScript), not a hands-on benchmark.

**Overall:** a solid local-first prototype, roughly 35–45% of the feature set of Claude Code, Copilot CLI or OpenCode.

## What Forge already has

- Plan and build modes (plan exposes read-only tools only).
- Permission and trust model, with per-project grants, `/diff` and `/undo`.
- Session persistence (`/sessions`, `/resume`, `--continue`) and `/compact`.
- Skills and custom subagents, loaded from `.forge`, `.claude` and `.opencode` directories.
- Project instructions via AGENTS.md, CLAUDE.md or copilot-instructions.md, plus `/init`.
- TUI with streaming output, a live todo checklist and themes.
- Image input with vision-model support.
- SSRF-guarded `web_fetch`.
- Ollama model setup and tuning flow.

## Comparison

| Area | Forge | Claude Code / OpenCode / Copilot CLI |
|---|---|---|
| Tools | 14 (file, read-only git, shell, web fetch, todos, skills, agents) | Also glob, multi-edit, web search, notebooks, LSP, background shells |
| MCP | None | Full MCP support |
| Hooks and plugins | None | Hooks, plugins, custom slash commands |
| Providers | One OpenAI-compatible endpoint | Many providers, with a model picker |
| Context | Tuned for small local models (8k) | 200k+ context, auto-compaction, prompt caching |
| Git and GitHub | Status, diff and log only | Commits, PRs, issues, code review |
| Sandboxing | Permission prompts only | OS-level sandbox, allow/deny rule syntax |
| Shell | Foreground commands only | Background processes, interactive sessions |
| Tests and CI | Standalone scripts, no framework or CI | Headless/CI mode, SDK, IDE integrations |
| Model quality | Limited by small local models | Frontier models (the biggest gap) |

## Roadmap (priority order)

1. ~~**MCP client support.**~~ Done (`src/mcp/`, `/mcp`). Highest capability gain for the least work.
2. **More tools:** ~~`glob`~~, ~~`multi_edit`~~ (done), background-shell tool (all done).
3. ~~**Multi-provider and model picker,**~~ Done (`src/providers.ts`, `forge provider`, `/model` picker).
4. ~~**Headless mode** with JSON output, a test runner and CI.~~ Done: `forge -p "..." --output-format json|stream-json [--yes] [--plan] [--allowed-tools a,b]` (`src/headless.ts`), `npm test` (offline scripts via `src/test/run-all.ts`), `.github/workflows/ci.yml`, and `npm run eval` (`src/eval/run.ts`, live-LLM pass/fail tasks). Still open: migrating to vitest.
5. ~~**Hooks and user-defined slash commands.**~~ Done (`src/hooks/`, `.forge/commands`).
6. ~~**Git write operations** and `gh` integration.~~ Done (`git_commit`, `git_branch`, `git_push`, `gh_view`, `gh_pr_create` in `src/tools/git/`).
7. ~~**Diagnostics tool,**~~ Done (`diagnostics` runs tsc, go vet or a Python syntax check and returns `file:line` errors). A full language-server client is still open.

- **Verify loop:** done. In build mode, after `create_file`/`edit_file`/`multi_edit_file`, Forge runs `diagnostics` before accepting the final answer and feeds errors back (max 2 rounds; `src/session/verify.ts`). After diagnostics pass it also runs the project's tests (trusted projects only). Disable with `FORGE_VERIFY=0` / `FORGE_VERIFY_TESTS=0`. The repo map and `repo_map` tool only apply to projects with 12+ source files (`FORGE_REPOMAP=0` disables).

## Notes

- New tools follow the repo convention: `<name>.ts` for logic and `<name>.tool.ts` for the `defineTool` wrapper. Add each to its `index.ts` array and to `AGENT_TOOLS` in `src/agent-tools.ts`.
- Context limits are in `src/session/limits.ts`. Raise their defaults when adding hosted providers.
