# Using Forge

[Documentation home](README.md) · [Forge](../../Readme.md)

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

General mode preserves open Markdown checklist items when a full-document result needs clipping, if the index fits; partial results are explicitly labeled. See [context diagnostics](#context-diagnostics).

Dedicated media, browser, and automation tools are future integrations, not
built-in capabilities provided by this profile.

## Interactive workflow

In the TUI, press Shift+Tab (or use `/plan` and `/build`) to switch between
**plan mode** (read-only investigation that produces a plan) and **build mode**
(implements the plan, writes need approval).

Run `/init` in the TUI to have Forge scan the repo and write (or improve)
an `AGENTS.md`. Forge reads `AGENTS.md` (falling back to `CLAUDE.md` or
`.github/copilot-instructions.md`) plus personal notes in `~/.forge/AGENTS.md`
on every turn. Project instructions are subject to trust.

### Interactive command reference

| Command | Purpose |
| --- | --- |
| `/help` | List supported commands. |
| `/plan`, `/build` | Switch between planning and implementation. |
| `/init` | Generate or improve project instructions. |
| `/diff`, `/undo` | Review or revert Forge file edits. |
| `/rewind` | Restore files, conversation, or both to before an earlier prompt. |
| `/compact` | Summarize older turns. |
| `/sessions`, `/resume [n]` | Inspect or resume sessions. |
| `/trust` | Trust this project and remember project-specific grants. |
| `/yolo` | Auto-approve in trusted projects, subject to permission rules. |
| `/permissions` | Inspect permissions. |
| `/copy` | Copy a response. |
| `/model [plan\|build] <name>` | Choose a model; see [configuration](model-configuration.md). |
| `/theme forest\|midnight\|light` | Change colors on next launch (or use `FORGE_THEME`). |
| `/setup`, `/status` | Check model setup or inspect token usage. |
| `/skill`, `/agent`, `/mcp` | Use or inspect integrations. See [integrations](integrations.md). |

For multi-line prompts press Ctrl+J (or end a line with a backslash) before Enter.
Responses stream and render as Markdown, and multi-step work shows a live
checklist. The footer and `/status` show token usage.

## Attachments

Images: press Ctrl+V (or `/image`) to attach an image from the clipboard
(screenshots, or a file copied in Finder), use `/image <path>`, or mention/drag
a file (`@shot.png`, up to four per message). If clipboard access fails, Forge
says why and you can use `/image <path>`.

Image turns use the current model when it is a hosted provider; otherwise a
local vision model (`forge-vision` if built via `forge setup vision`,
otherwise auto-detected from installed models, or set with
`/model vision <name>` / `FORGE_VISION_MODEL`). If no vision model is available,
or the model rejects images, Forge continues with text only and tells you.
Tag a page with `@https://…` (up to two per prompt) to attach its text.

## Context diagnostics

Use the context trace to inspect the routing, estimated budget, selected tools
and evidence representations. Traces omit raw prompt/file contents; source paths
and metadata are included. See [retrieval evaluation](../retrieval-evaluation.md)
and [semantic retrieval](../semantic-retrieval.md) for evaluation and experimental
embedding configuration.

```sh
forge --profile general -p "What does docs/todo.md say about Windows sandbox?" \
  --trace-context --output-format json
```

## CLI reference

```sh
forge --continue
forge -p "your prompt" --output-format json
forge doctor
forge rules
forge audit
forge setup
forge setup vision
```

Use the [headless CLI guide](../headless.md) for automation flags and examples,
[the current TypeScript SDK guide](../sdk.md) for in-process integration,
[safety](../safety.md) for rules and audit behavior, and
[configuration](model-configuration.md) for model setup.
