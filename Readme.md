# Forge

**A local-first agentic AI runtime for coding and everyday work.**

Use local models through Ollama, connect hosted models when needed, and work
with your files and tools from the terminal. Forge is designed to make smaller
models more useful through context retrieval, tool execution and verification.

## Quick start

Requires **Node.js 22+**, [Ollama](https://ollama.com) for local inference, and
Node.js 26+ for the full-screen terminal UI.

```sh
git clone https://github.com/building-for-fun/forgeAI.git
cd forgeAI
ollama pull qwen3:4b-instruct
./install.sh
```

Run Forge from your project directory:

```sh
forge
forge --profile general
forge -p "Summarize the notes in this directory" --profile general
```

Prefer a packaged installation? See [installation options](docs/user-guide/getting-started.md).

## What can Forge do?

- **Coding:** investigate repositories, plan changes, edit files, run diagnostics
  and work with Git.
- **General-purpose work:** read and organize documents, summarize notes and
  create action plans.
- **Local context intelligence:** retrieve relevant source excerpts, optionally
  use local embeddings, and trace which evidence was selected.
- **Extensibility:** connect MCP servers, install skills, configure agents and
  use hosted or local model providers.
- **Controlled execution:** permission rules, approvals, sandboxing and audit logs.

## Documentation

| Start here | Learn more |
| --- | --- |
| [Getting started](docs/user-guide/getting-started.md) | [Configuration and models](docs/user-guide/model-configuration.md) |
| [Using Forge](docs/user-guide/usage.md) | [Skills, tools and integrations](docs/user-guide/integrations.md) |
| [Headless mode and SDK](docs/headless.md) | [Safety and permissions](docs/safety.md) |
| [Context and retrieval](docs/user-guide/README.md#context-and-retrieval) | [Full documentation](docs/user-guide/README.md) |

## Project

[Changelog](CHANGELOG.md) · [Releases](https://github.com/building-for-fun/forgeAI/releases) ·
[Roadmap](docs/todo.md) · [Issues](https://github.com/building-for-fun/forgeAI/issues)

Forge is a work in progress. Dedicated media, browser and automation
integrations are future capabilities, not built-in features today.
