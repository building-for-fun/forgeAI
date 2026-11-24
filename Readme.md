# Forge

Local agentic coding assistant (Ollama by default).

## Install

Requires Node 22+ (Node 26+ for the TUI, see `.nvmrc`) and [Ollama](https://ollama.com).

```sh
git clone https://github.com/akshitbatra/forgeAI.git && cd forgeAI
ollama pull qwen3:4b-instruct
./install.sh        # installs deps, links `forge`, creates ~/.forge/.env, builds the model
```

Then run `forge` in any project:

```sh
forge                # interactive TUI
forge "your prompt"  # one-shot
forge --cli          # classic REPL
forge setup          # (re)build the forge-fast Ollama model
```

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