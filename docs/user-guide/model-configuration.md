# Configuration and models

[Documentation home](README.md) · [Forge](../../Readme.md)

## Configuration sources

Configuration lives in `~/.forge/.env` or a `.env` in the current directory.
Environment variables take precedence, then the personal configuration, then
the project configuration. See [the example environment file](../../.env.sample).

| Setting | Default / purpose |
| --- | --- |
| `LLM_BASE_URL` | `http://127.0.0.1:11434/v1` |
| `LLM_MODEL` | `forge-fast` |
| `LLM_API_KEY` | `ollama` for the local endpoint |
| `FORGE_PROFILE` | `code`; use `general` for document-oriented tasks |
| `FORGE_NUM_CTX` | Override the detected model context size |
| `FORGE_AUTO_CTX` | Set to `0` to disable automatic context sizing during tuning |
| `FORGE_CHARS_PER_TOKEN` | Character-to-token estimation for request sizing |
| `LLM_TIMEOUT_MS` | Request timeout; see the example configuration |
| `FORGE_REDACT` | Redaction mode: default, strict, or off |
| `FORGE_ALLOW_ENV` | Comma-separated allowed environment variables for subprocesses |
| `FORGE_THEME` | Terminal UI theme |
| `FORGE_UI` | Set to `repl` to force the plain readline UI |

Do not commit API keys or put literal secrets in shared configuration. See
[safety](../safety.md) for permission, redaction and sandbox details.

## Local Ollama models

```sh
forge setup
forge setup vision
forge setup llama3.2:3b 32k
```

The default setup builds `forge-fast` from the supported default base
`qwen3:4b-instruct`. The vision setup builds `forge-vision` from
`qwen2.5vl:7b` (approximately 6 GB download). The custom setup example builds a
tuned variant named `forge-llama3.2-3b`.

An optional context argument selects the context window. By default Forge
auto-fits the tuned context to available memory — Apple Silicon unified memory,
NVIDIA free VRAM, or CPU RAM — capped at 32k. Set `FORGE_AUTO_CTX=0` to use the
template's 16k setting instead. The TUI equivalent is `/model tune <base> [ctx]`.

Forge auto-detects the loaded context of Ollama and LM Studio models.
`FORGE_NUM_CTX` overrides that detection.

## Model providers

besides local Ollama, use hosted models as `provider/model`, for example `/model openai/gpt-4o` or `/model plan openrouter/anthropic/claude-sonnet-4`. Presets: openai, anthropic, gemini, openrouter, groq, lmstudio. Set the key through its env var (`OPENAI_API_KEY`, ...) or `forge provider add openai --key sk-...`; add any OpenAI-compatible endpoint with `forge provider add <name> --url https://... --key-env MY_KEY`. `/model <text>` filters a picker over every available model; plan and build can use different models.

Model selection for plan and build is stored in `~/.forge/settings.json`.
Use `/model vision <name>` or `FORGE_VISION_MODEL` to select the local vision model.

## Smaller context windows

tool schemas count against the request budget. When they would crowd out the conversation, Forge leaves out optional tool groups (git write/gh, background shell, agents/skills/web) the prompt doesn't mention, then MCP tools, and says so. Raise `num_ctx` (or `FORGE_MAX_CONTEXT_CHARS`) to offer everything.

See [context and retrieval](README.md#context-and-retrieval) for optional local
semantic retrieval, trace diagnostics and benchmark configuration.
