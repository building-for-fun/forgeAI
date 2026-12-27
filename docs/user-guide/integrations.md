# Skills, tools and integrations

[Documentation home](README.md) · [Forge](../../Readme.md)

## Skills and custom agents

- **Skills**: `.forge/skills/<name>/SKILL.md` with `name`/`description` frontmatter and instructions as the body. The model sees the list and loads one with `use_skill`; you can also run `/skill <name> [task]`.
- **Custom agents**: `.forge/agents/<name>.md` with `description`, optional `tools` (e.g. `read, grep, edit, bash`; default is read-only) and `model` frontmatter; the body is its system prompt. The model delegates with `run_agent` (fresh context, returns only the final answer), or run `/agent <name> <task>`.
- Also read from `.claude/skills`, `.claude/agents`, `.opencode/skill(s)` and `.opencode/agent(s)`, plus personal ones in `~/.forge/skills` and `~/.forge/agents`. Project files load only in **trusted** projects (`/trust`). `/skills` and `/agents` list what was found.

- **MCP servers**: configure in `~/.forge/mcp.json` (or, in trusted projects, `.forge/mcp.json` / `.mcp.json`) using the `{ "mcpServers": { "name": { "command": "...", "args": [] } } }` format; `{ "url": "https://..." }` connects over HTTP. Tools appear as `mcp__<server>__<tool>`. Tools marked `readOnlyHint` run freely; all others need approval. `/mcp` lists servers.

- **Installing skills and MCP servers**:
  - `forge skill add anthropics/skills/skills/pdf` (also `owner/repo[@ref]`, GitHub `/tree/` URLs, git URLs or local paths). Use `--list` to preview, `--skill <name>` or `--all` to choose, `--project` to install per project, plus `forge skill list|remove`. Skills are prompts: review sources you don't trust.
  - `forge mcp add <name> -- npx -y <package>`, `forge mcp add <name> --url https://...`, or `forge mcp add --preset context7` (see `forge mcp presets`). Supports `--env KEY=VALUE`, `--header KEY=VALUE`, `--project`, and `forge mcp list|remove`. Restart Forge to connect.

- **Background processes**: `bg_start` runs a dev server or watcher (always asks for approval), `bg_output` reads new output, `bg_stop` ends it. Everything is killed when Forge exits.
- **Code intelligence (LSP)**: `lsp` asks a language server for `definition`, `references`, `hover`, `symbols` or `workspace_symbols` (1-based line/character). It auto-detects `typescript-language-server` (TS/JS), `pyright-langserver` (Python), `gopls` and `rust-analyzer` on your `PATH`; if one is missing the tool says how to install it. Override a command with `FORGE_LSP_<TYPESCRIPT|PYTHON|GO|RUST>="cmd --stdio"`. Servers run inside the sandbox, start on first use and stop on exit. Read-only, so it also works in plan mode and for subagents.
- **Diagnostics**: `diagnostics` runs the project's type checker (tsc, `go vet`, or a Python syntax check) and returns concise `file:line` errors, optionally for one path. It is read-only, so it also works in plan mode.
- **Git and GitHub**: `git_commit`, `git_branch`, `git_push` and `gh_pr_create` always ask for approval. They never amend, force-push, skip hooks, stage secret-like files (`.env`, keys), or push `main`/`master`. `gh_view` reads PRs, issues, checks and CI runs through a fixed set of read-only `gh` queries.
- **Hooks**: `~/.forge/hooks.json` (and `.forge/hooks.json` in trusted projects) run shell commands on `PreToolUse`, `PostToolUse` and `UserPromptSubmit`:
  `{ "hooks": { "PreToolUse": [{ "matcher": "edit_file|multi_edit_file", "command": "./check.sh", "timeout": 10 }] } }`.
  The event JSON arrives on stdin. Exit code 2 blocks the action (stderr is the reason); other failures only warn. `PostToolUse` and `UserPromptSubmit` stdout is fed back to the model. `matcher` is a regex on the tool name.
- **Custom slash commands**: `.forge/commands/<name>.md` (also `.claude/commands`, `.opencode/command(s)`, `~/.forge/commands`; project ones need trust). The body is the prompt; `$ARGUMENTS` and `$1`, `$2`... are replaced, otherwise arguments are appended. They show up in the `/` menu.

See [safety](../safety.md) for project trust, approval rules and sandboxing,
[configuration](model-configuration.md) for providers, and [headless mode](../headless.md)
for scripting and SDK integration.

The general profile exposes a smaller model-facing tool set than the coding
profile. See [agent profiles](usage.md#agent-profiles) before enabling or
expecting particular integrations.
