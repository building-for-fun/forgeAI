# Forge — local agentic coding assistant (TypeScript ESM, Node per `.nvmrc`)

## Commands

- `npm run typecheck` — type check (no linter).
- `npm test` — all offline tests; `npx tsx src/test/<name>.ts` runs one (node:assert, exit 1 on failure). `agent-session`, `test-ollama`, `test-stream`, `benchmark` need live Ollama.
- `npm start` — runs `bin/forge.mjs`: full-screen TUI on Node 26+ (`--experimental-ffi`), plain readline UI on older Node. One-shot: `npx tsx src/index.ts "prompt"`.
- `npm run model:build[:vision]` — build Ollama models (Ollama must run).

## Layout

- `bin/forge.mjs` dispatches: no args → TUI (`src/tui/app.ts`); prompt → `src/index.ts` → `src/agent.ts`; `setup` → `src/modelfile.ts`; `skill|mcp|provider` → `src/manage.ts`.
- Chat loop: `src/session/agent-session.ts` (limits in `src/session/limits.ts`; tuned-model context sizing in `src/hardware.ts`). Tools: singleton `toolRegistry` in `src/tools/index.ts`.
- Trust `package.json` and code over `.github/copilot-instructions.md`.

## Conventions

- Extensionless relative imports; `strict` TS.
- New tool = `<name>.ts` (logic) + `<name>.tool.ts` (`defineTool`) + register in `src/tools/index.ts` + add to `AGENT_TOOLS` in `src/agent-tools.ts` (else TUI never offers it).
- Schemas: `z.strictObject` with `.describe()` on every field.
- Write tools return `prepare()` → `{ preview, apply }`; mutate only in `apply()`.
- Return `success()` / `rejected()` / `failure()`; never throw.
- Permissions: `read` auto, `execute` denied, `write` needs approval unless `autoApprove()`. `run_command` is sandboxed, rejects shell operators, and auto-approves only read-only commands (`npm run typecheck|lint|test|build`, read-only `git`, `<tool> --version`); see `isSafeCommand` in `src/tools/shell/run-command.ts`.
- Config precedence: env > `~/.forge/.env` > `./.env`. Vars: `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`, `LLM_TIMEOUT_MS`, `FORGE_MAX_ITERATIONS|CONTEXT_CHARS|TOOL_OUTPUT_CHARS`, `FORGE_NUM_CTX`, `FORGE_AUTO_CTX=0`, `FORGE_REDACT`, `FORGE_ALLOW_ENV`.
- Project instructions reload every turn, truncated at **3000 chars** — keep this file under that.
- Conventional commits (`feat:`, `fix:`, `refactor:`).

## Documentation

- Follow [the documentation strategy](docs/documentation-strategy.md); [docs/README.md](docs/README.md) is the central navigation page.
- Update the relevant docs in the same change as CLI, configuration, SDK, tool, permission or user-visible behavior changes. Keep examples aligned with implementation; label proposed and experimental behavior clearly.
- For user-visible features and fixes, update `CHANGELOG.md` under `[Unreleased]` in the same change. Include why it matters, how to try it, compatibility or limitations, and measured validation only when available.

## Release notes

Promote Unreleased notes to the exact version heading when bumping manifest and lockfile. GitHub releases use that section.
