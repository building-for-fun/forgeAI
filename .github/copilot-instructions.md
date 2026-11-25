# Copilot Instructions

Forge is a local agentic coding assistant (TypeScript, ESM, Node per `.nvmrc`) that talks to an OpenAI-compatible endpoint (default: Ollama) and exposes a tool-calling loop via an OpenTUI-based TUI (plus one-shot prompts).

## Commands

- `./install.sh` – installs deps and globally links the `forge` command (`bin/forge.mjs`, which runs the TS sources via tsx; TUI needs Node 26 `--experimental-ffi` and `forge` exits with a message without it).
- `npm start` / `npm run dev:tui` – the TUI (`node --experimental-ffi --import tsx src/tui/app.ts`); one-shot prompts: `npx tsx src/index.ts "prompt"`.
- `npm run typecheck` – `tsc --noEmit` (the only lint/build step).
- `npm run model:build:vision` – builds `forge-vision` from `ollama/Modelfile` (qwen2.5vl:7b); preferred by `resolveVisionModel`.
- `npm run model:build` – builds the `forge-fast` Ollama model from `ollama/Modelfile.fast`; `npm run model:build -- <base>` (or `forge setup <base>`, `/model tune <base>`) renders that template with another `FROM` via `src/modelfile.ts` and builds `forge-<base>`.
- There is no test framework. Tests in `src/test/*.ts` are standalone scripts using `node:assert`; run one with `npx tsx src/test/tool-permissions.ts`. Some (`test-ollama`, `test-stream`, `benchmark`, `agent-session`) need a live LLM.
- Config: env vars `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY` (defaults: local Ollama, `forge-fast`, `ollama`), loaded by `src/llm.ts` from the environment, then `~/.forge/.env`, then `./.env`.

## Architecture

- Project instructions: `src/instructions.ts` reloads `~/.forge/AGENTS.md` plus the first of `AGENTS.md`/`CLAUDE.md`/`.github/copilot-instructions.md` on every turn (the session takes a system-prompt function). `/init` (`src/init.ts`) pre-gathers repo facts into one prompt so the model just writes `AGENTS.md` via `create_file`/`edit_file`.
- `src/index.ts` → `src/agent.ts` (`createAgentSession`, `runAgent`) builds the system prompt and an `AgentSession`.
- `src/session/agent-session.ts` runs the chat loop: bounded to limits from `src/session/limits.ts` (overridable via `FORGE_MAX_ITERATIONS`, `FORGE_MAX_CONTEXT_CHARS`, `FORGE_MAX_TOOL_OUTPUT_CHARS`; defaults assume `num_ctx 8192` in the Modelfile) because it targets small local models. Dropped turns are condensed into a system note. `context.ts` selects which past turns fit the budget; `AgentSession` has plan/build modes (`setMode`): plan exposes only read-only tools (`toolRegistry.isReadOnly`) and stores its answer as the plan injected into the next build turn; near the iteration limit tools are withdrawn to force a final answer. `events.ts` defines `AgentSessionOptions` (`onEvent`, `allowedTools`) used by the TUI to observe the session.
- `src/tools/index.ts` creates the singleton `toolRegistry` and registers `filesystemTools`, `gitTools` and `shellTools`. New tools must be added to the relevant `index.ts` array.
- `src/tools/registry.ts` `execute()` pipeline: parse JSON args → Zod validate → `prepare()` (write tools) → `PermissionManager.authorize` → run/apply. Errors are returned as `ToolResult`, not thrown.
- `src/permissions/manager.ts`: `read` auto-allowed; `execute` always denied; `write` requires a non-empty preview and user approval (unless the tool's `autoApprove(args)` returns true, e.g. `run_command` for `npm run typecheck`/`git status`) via an `ApprovalHandler` (terminal prompt by default; the TUI swaps in its own via `setApprovalHandler`).
- Streaming: `AgentSession` uses `stream: true` and emits `message.delta`/`message.end`; the TUI renders deltas into a markdown block (`ConversationView.streamAssistant`). `update_todos` (`src/tools/todo`) emits `todos.updated` for the live checklist; the TUI also has its own tool allowlist (`AGENT_TOOLS` in `src/tui/app.ts`) that new tools must be added to.
- Trust and grants: `src/permissions/trust.ts` stores per-project (git root) trust and "always allow" grants in `~/.forge/trust.json` (`FORGE_HOME` overrides). Untrusted projects get no autoApprove/yolo/persisted grants and ignore AGENTS.md.
- Undo and sessions: tools that declare `affectedPath` are snapshotted by the registry into `src/session/changes.ts` (`/diff`, `/undo`); `src/session/store.ts` persists turns per project under `~/.forge/sessions` (`/sessions`, `/resume`, `forge --continue`); `AgentSession.compact()` backs `/compact`.
- Polish: colors come from `src/tui/theme.ts` (chosen at startup from `FORGE_THEME` or settings; `/theme` only saves); token usage is captured from streamed `usage` in `AgentSession.getUsage()`; `src/setup.ts` backs `/setup` and the startup check; image input lives in `src/images.ts` (clipboard/file loading, vision-model resolution) and `withImages` in `agent-session.ts` attaches base64 to the request only, never to stored turns; `@https://` mentions are fetched via the SSRF-guarded `webFetchTool` in `expandMentions`.
- Extensions: `src/extensions/registry.ts` loads skills (`<dir>/<name>/SKILL.md`) and custom agents (`<dir>/<name>.md`) from `.forge`/`.claude`/`.opencode` dirs and `~/.forge`; project ones only when trusted. They are advertised in the system prompt (`describeExtensions`) and used via the `use_skill` / `run_agent` tools (`src/tools/extensions`); `run_agent` runs a nested `AgentSession` (`subagent: true`) with a resolved tool allowlist and no recursion.
- `src/cli/` holds the installers (`forge skill|mcp|provider`) and the one-shot terminal helper; `src/tui/` is the OpenTUI interface (`app.ts`, `approval.ts`, slash commands).

## Conventions

- Each tool is split in two files: `<name>.ts` holds the logic, `<name>.tool.ts` wraps it with `defineTool({ name, description, access, schema, ... })` from `src/tools/types.ts`. Schemas are `z.strictObject` with `.describe()` on every field (they become the LLM's JSON schema).
- Write tools must supply `prepare()` (preferred; returns `{ preview, apply }`) or `preview()`; the registry rejects them otherwise. `prepare()` must not modify anything; mutation happens only in `apply()`. `execute` on prepared tools just returns a `failure(...)`.
- Return results with `success()`, `rejected()`, `failure()` helpers (`ToolResult { status, message }`).
- Imports are extensionless relative paths (`moduleResolution: Bundler`); `strict` TS.
- Logging uses a `[Forge]` prefix.
