# Forge — local agentic coding assistant (TypeScript ESM, Node per `.nvmrc`)

## Commands

- `npm run typecheck` — the only check. No lint, no test framework, no CI workflows.
- Tests are standalone scripts: `npx tsx src/test/<name>.ts` (node:assert; exit 1 on failure).
  `agent-session`, `test-ollama`, `test-stream`, `benchmark` need a live Ollama at `127.0.0.1:11434` and fail without it.
- `npm start` — the TUI; needs Node 26+ (`--experimental-ffi`; `.nvmrc` pins v26.13.1). There is **no** `dev:tui` script despite older docs.
- One-shot: `npx tsx src/index.ts "prompt"` (Node 22+ suffices) or `forge "prompt"`.
- `npm run model:build` / `npm run model:build:vision` — build the Ollama models; requires Ollama running and the base model pulled.

## Layout / entrypoints

- `bin/forge.mjs` dispatches: no args → TUI (`src/tui/app.ts`), prompt → one-shot (`src/index.ts` → `src/agent.ts`), `setup` → `src/modelfile.ts`, `skill|mcp|provider` → `src/manage.ts`.
- `src/session/agent-session.ts` runs the chat loop (budgets/limits in `src/session/limits.ts`); `src/tools/index.ts` creates the singleton `toolRegistry`.
- Deeper architecture notes: `.github/copilot-instructions.md` — useful but stale in places; trust `package.json` and code over any doc.

## Conventions & gotchas

- ESM, `strict` TS, extensionless relative imports (`moduleResolution: "Bundler"`).
- Adding a tool = four touches: logic in `<name>.ts`, `defineTool` wrapper in `<name>.tool.ts`, register in `src/tools/index.ts`, **and** add the name to `AGENT_TOOLS` in `src/agent-tools.ts` — otherwise the TUI never offers it.
- Tool schemas are `z.strictObject` with `.describe()` on every field (they become the LLM's JSON schema).
- Write tools must return `prepare()` → `{ preview, apply }` (the registry rejects them otherwise); `prepare()` must not mutate — all mutation happens in `apply()`.
- Return results with the `success()` / `rejected()` / `failure()` helpers; errors are returned as `ToolResult`, never thrown.
- Permissions: `read` auto-allowed, `execute` always denied, `write` needs approval unless `autoApprove()` returns true. `run_command` auto-approves only `npm run typecheck|lint|test|build` and `git status|diff|log|show`; it parses argv directly and rejects shell operators (`&&`, pipes).
- Plan mode (Shift+Tab, `/plan`) exposes only read-only tools; build-mode writes need approval (`/trust`, `/yolo` adjust this).
- Forge re-reads this file plus `~/.forge/AGENTS.md` **every turn**, but truncates project instructions at **3000 chars** — keep this file under that. First match wins among `AGENTS.md` → `CLAUDE.md` → `.github/copilot-instructions.md`; untrusted projects ignore them.
- Config: precedence real env > `~/.forge/.env` > `./.env`; vars `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` (defaults: local Ollama / `forge-fast`). Budget overrides: `FORGE_MAX_ITERATIONS`, `FORGE_MAX_CONTEXT_CHARS`, `FORGE_MAX_TOOL_OUTPUT_CHARS`. Security: `FORGE_REDACT` (`default|strict|off`), `FORGE_ALLOW_ENV` (secret-like env vars kept for subprocesses).
- Commits use conventional style (`feat:`, `fix:`, `refactor:`).
