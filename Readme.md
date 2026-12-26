# Forge

Local agentic coding assistant (Ollama by default).

## Install

Requires Node 22+ (Node 26+ for the full-screen TUI, see `.nvmrc`; on older Node `forge` starts a plain readline chat UI with the same tools, approvals and `/commands`) and [Ollama](https://ollama.com).

```sh
git clone https://github.com/akshitbatra/forgeAI.git && cd forgeAI
ollama pull qwen3:4b-instruct
./install.sh        # installs deps, links `forge`, creates ~/.forge/.env, builds the model
```

Then run `forge` in any project:

```sh
forge                # interactive TUI (readline UI on Node < 26)
forge --repl         # force the plain readline UI (or FORGE_UI=repl); /help lists its commands
forge "your prompt"  # one-shot
forge -p "your prompt" --output-format json --yes   # headless for scripts/CI, see docs/headless.md
forge doctor         # check Node, model server, config, sandbox, tools (exit 1 on problems)
forge rules          # list/add/remove/check allow-ask-deny permission rules
forge audit          # what Forge ran/changed (docs/safety.md)
forge setup          # (re)build the forge-fast Ollama model
forge setup vision   # build forge-vision (qwen2.5vl:7b, ~6 GB download) for image input
forge setup llama3.2:3b 32k   # build a tuned variant (forge-llama3.2-3b), optional context (default: auto-fit to this machine's memory — Apple Silicon unified memory, NVIDIA free VRAM, or CPU RAM — capped at 32k; set FORGE_AUTO_CTX=0 for the template's 16k); or /model tune <base> [ctx] in the TUI. Forge auto-detects the loaded context of Ollama/LM Studio models; FORGE_NUM_CTX overrides
```

## Agent profiles

Forge defaults to its original coding assistant. The general profile uses the
same runtime, providers, permissions and SDK, with a general-purpose system prompt
and a smaller set of model-facing tools.

```sh
forge --profile code
forge --profile general
forge --profile general -p "Summarize the notes in this directory"
forge -p "Draft a launch checklist" --profile general --output-format json
```

Set `FORGE_PROFILE=general` to select the default profile. An explicit profile
takes precedence. Sessions are listed and resumed within the selected profile;
existing saved sessions without a profile are treated as coding sessions.

The general profile offers file reading/writing, URL fetching, checklists,
skills, and configured MCP tools. It does not offer built-in coding, shell,
Git or subagent tools, and it skips automatic code verification. File and MCP
permissions, project hooks, and user-invoked UI commands are unchanged: profiles
are not a security sandbox. Plan mode and `--allowed-tools` further restrict
the model-facing tool set.

SDK: `runForge({ prompt: "Draft a checklist", profile: "general" })`.
For an explicit request like `Summarize the notes in this directory`, the general
profile first lists the current directory and reads up to three visible text
notes (or fallback text documents), up to 60 lines per file, using the normal
permission-aware tools. It then asks the model to summarize the bounded sample;
it does not require the model to choose a tool first. Larger or differently
phrased tasks still use the ordinary agent loop.

For context diagnostics, run `forge --profile general -p "Create an action plan based on docs/todo.md" --trace-context --output-format json`. The trace reports estimated character budget, selected tools, and whether retrieved evidence was clipped, without including raw prompt/file contents. General mode preserves open Markdown checklist items when a full-document result needs clipping, if the index fits; partial results are explicitly labeled.

Dedicated media, browser, and automation tools are future integrations, not
built-in capabilities provided by this profile.

**Safety:** writes need approval, shell commands run in an OS sandbox (macOS, Linux), you can define allow/ask/deny rules, and every write-class call is audit-logged. See [docs/safety.md](docs/safety.md).

In the TUI, press Shift+Tab (or use `/plan` and `/build`) to switch between **plan mode** (read-only investigation that produces a plan) and **build mode** (implements the plan, writes need approval).

Run `/init` in the TUI to have Forge scan the repo and write (or improve) an `AGENTS.md`. Forge reads `AGENTS.md` (falling back to `CLAUDE.md` or `.github/copilot-instructions.md`) plus personal notes in `~/.forge/AGENTS.md` on every turn.

Other TUI commands: `/diff` and `/undo` (review/revert Forge's file edits), `/rewind` (go back to before any earlier prompt: restore files, the conversation, or both), `/compact` (summarize old turns), `/sessions` and `/resume [n]` (or `forge --continue`) to pick up a saved session, `/trust` (trust this project: loads AGENTS.md, remembers "always allow" per project), `/yolo` (auto-approve in trusted projects), `/permissions`, `/copy`, and `/model [plan|build] <name>` to switch Ollama models (separately for plan and build; saved in `~/.forge/settings.json`). For multi-line prompts press Ctrl+J (or end a line with `\`) before Enter. `/theme forest|midnight|light` (applies on next launch, or set `FORGE_THEME`) changes colors, `/setup` checks the Ollama server and model (also checked at startup), and `/status` plus the footer show token usage. Images: press Ctrl+V (or `/image`) to attach an image from the clipboard (screenshots, or a file copied in Finder), use `/image <path>`, or mention/drag a file (`@shot.png`, up to 4 per message). If clipboard access fails, Forge says why and you can use `/image <path>`. Image turns use the current model when it is a hosted provider; otherwise a local vision model (`forge-vision` if built via `forge setup vision`, otherwise auto-detected from installed models, or set with `/model vision <name>` / `FORGE_VISION_MODEL`). If no vision model is available, or the model rejects images, Forge continues with the text only and tells you. Tag a page with `@https://…` (up to 2 per prompt) to attach its text. Responses stream and render as markdown, and multi-step work shows a live checklist.

### Skills and custom agents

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
- **Small context windows**: tool schemas count against the request budget. When they would crowd out the conversation, Forge leaves out optional tool groups (git write/gh, background shell, agents/skills/web) the prompt doesn't mention, then MCP tools, and says so. Raise `num_ctx` (or `FORGE_MAX_CONTEXT_CHARS`) to offer everything.
- **Git and GitHub**: `git_commit`, `git_branch`, `git_push` and `gh_pr_create` always ask for approval. They never amend, force-push, skip hooks, stage secret-like files (`.env`, keys), or push `main`/`master`. `gh_view` reads PRs, issues, checks and CI runs through a fixed set of read-only `gh` queries.
- **Hooks**: `~/.forge/hooks.json` (and `.forge/hooks.json` in trusted projects) run shell commands on `PreToolUse`, `PostToolUse` and `UserPromptSubmit`:
  `{ "hooks": { "PreToolUse": [{ "matcher": "edit_file|multi_edit_file", "command": "./check.sh", "timeout": 10 }] } }`.
  The event JSON arrives on stdin. Exit code 2 blocks the action (stderr is the reason); other failures only warn. `PostToolUse` and `UserPromptSubmit` stdout is fed back to the model. `matcher` is a regex on the tool name.
- **Custom slash commands**: `.forge/commands/<name>.md` (also `.claude/commands`, `.opencode/command(s)`, `~/.forge/commands`; project ones need trust). The body is the prompt; `$ARGUMENTS` and `$1`, `$2`... are replaced, otherwise arguments are appended. They show up in the `/` menu.
- **Model providers**: besides local Ollama, use hosted models as `provider/model`, for example `/model openai/gpt-4o` or `/model plan openrouter/anthropic/claude-sonnet-4`. Presets: openai, anthropic, gemini, openrouter, groq, lmstudio. Set the key through its env var (`OPENAI_API_KEY`, ...) or `forge provider add openai --key sk-...`; add any OpenAI-compatible endpoint with `forge provider add <name> --url https://... --key-env MY_KEY`. `/model <text>` filters a picker over every available model; plan and build can use different models.

Config lives in `~/.forge/.env` (or a `.env` in the current directory):
`LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`. Defaults point at local Ollama / `forge-fast`.
Uninstall with `npm unlink -g forge`.

## Generate the Model (manual)

```sh
ollama pull qwen3:4b-instruct
ollama create forge-fast -f ollama/Modelfile.fast
```

Verify:

```sh
ollama show --modelfile forge-fast
```