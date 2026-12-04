# Copilot Instructions

Forge is a local agentic coding assistant (TypeScript, ESM, Node per `.nvmrc`). It talks to an OpenAI-compatible endpoint (default: Ollama) through a tool-calling loop, exposed via an OpenTUI TUI and one-shot prompts.

## Commands

- `./install.sh` — install deps and link the `forge` command (`bin/forge.mjs`, runs TS via tsx).
- `npm start` — runs `bin/forge.mjs`: TUI on Node 26+ (`--experimental-ffi`), readline UI on older Node. One-shot: `npx tsx src/index.ts "prompt"`.
- `npm run typecheck` — `tsc --noEmit`; the only lint/build step.
- `npm test` — runs all offline tests in `src/test/` (`npm test -- <substr>` filters). Run one: `npx tsx src/test/tool-permissions.ts`. `test-ollama`, `test-stream`, `benchmark`, `agent-session` need a live LLM.
- `npm run eval` — `src/eval/run.ts` (baseline `docs/eval-baseline.json`; live LLM).
- `npm run model:build` / `model:build:vision` — build `forge-fast` / `forge-vision` Ollama models. `npm run model:build -- <base>` (or `forge setup <base>`) builds `forge-<base>` from the template via `src/modelfile.ts`.
- Tuned-model context: `src/hardware.ts` fits `num_ctx` to Apple Silicon/NVIDIA/CPU memory (`FORGE_NUM_CTX` overrides, `FORGE_AUTO_CTX=0` disables).
- Config: `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`, `LLM_TIMEOUT_MS`; loaded by `src/llm.ts` from env, then `~/.forge/.env`, then `./.env`.

## Architecture

- `src/index.ts` → `src/agent.ts` (`createAgentSession`, `runAgent`) builds the system prompt and an `AgentSession`.
- `src/session/agent-session.ts` runs the streaming chat loop, bounded by `src/session/limits.ts` (`FORGE_MAX_ITERATIONS`, `FORGE_MAX_CONTEXT_CHARS`, `FORGE_MAX_TOOL_OUTPUT_CHARS`; defaults assume `num_ctx 8192` for small local models). Old turns are condensed into a system note; near the iteration limit tools are withdrawn to force a final answer. Plan mode exposes only read-only tools and injects its answer into the next build turn. `events.ts` defines `onEvent`/`allowedTools` used by the TUI.
- `src/tools/registry.ts` `execute()` pipeline: parse JSON → Zod validate → `prepare()` (write tools) → `PermissionManager.authorize` → run/apply. Errors come back as `ToolResult`.
- `src/permissions/manager.ts`: `read` auto-allowed; `execute` denied; `write` needs a preview plus approval via an `ApprovalHandler` (TUI swaps in its own), unless `autoApprove(args)` is true. Trust and "always allow" grants live in `~/.forge/trust.json` (`src/permissions/trust.ts`); untrusted projects get no auto-approval and ignore AGENTS.md.
- Instructions: `src/instructions.ts` reloads `~/.forge/AGENTS.md` plus the first of `AGENTS.md`/`CLAUDE.md`/`.github/copilot-instructions.md` every turn.
- Undo/sessions: tools declaring `affectedPath` are snapshotted into `src/session/changes.ts` (`/diff`, `/undo`); `src/session/store.ts` persists turns under `~/.forge/sessions`.
- Extensions: `src/extensions/registry.ts` loads skills and custom agents from `.forge`/`.claude`/`.opencode` and `~/.forge` (project ones only when trusted); used via `use_skill` / `run_agent` (nested `AgentSession`, no recursion).
- Images: `src/images.ts`; `withImages` attaches base64 to the request only, never to stored turns.
- Other subsystems: `src/mcp/`, `src/lsp/`, `src/hooks/`, `src/repomap/`, `src/graph/`, `src/headless.ts` (`docs/headless.md`), `src/security/` (`docs/safety.md`), `src/cli/` (`forge skill|mcp|provider`), `src/tui/`.

## Conventions

- Each tool is two files: `<name>.ts` (logic) and `<name>.tool.ts` (`defineTool({ name, description, access, schema, ... })` from `src/tools/types.ts`). Register it in `src/tools/index.ts` and add it to `AGENT_TOOLS` in `src/agent-tools.ts`, or the TUI never offers it.
- Schemas are `z.strictObject` with `.describe()` on every field.
- Write tools supply `prepare()` → `{ preview, apply }` (or `preview()`); `prepare()` must not mutate.
- Return `success()`, `rejected()`, `failure()`; do not throw.
- `run_command` parses argv directly, is sandboxed, and rejects shell operators; only read-only commands auto-approve (`npm run typecheck|lint|test|build`, read-only `git` such as `status|diff|log|show|blame|ls-files|rev-parse`, `<tool> --version`); see `isSafeCommand`.
- Extensionless relative imports (`moduleResolution: Bundler`); `strict` TS; `[Forge]` log prefix.
- Conventional commits (`feat:`, `fix:`, `refactor:`).
