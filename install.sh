#!/usr/bin/env bash
# Installs the `forge` command globally (symlinked to this checkout).
set -euo pipefail

cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is required (22+, 26+ for the TUI). See .nvmrc." >&2
  exit 1
fi

NODE_MAJOR="$(node -p 'process.versions.node.split(".")[0]')"

if [ "$NODE_MAJOR" -lt 22 ]; then
  echo "Node 22+ is required (found $(node -v))." >&2
  exit 1
fi

if [ "$NODE_MAJOR" -lt 26 ]; then
  echo "Warning: the interactive TUI needs Node 26+ (found $(node -v)); only 'forge \"prompt\"' will work until you upgrade."
fi

echo "Installing dependencies..."
npm install --no-audit --no-fund --silent

echo "Linking the forge command..."
npm link --silent

mkdir -p "$HOME/.forge"
if [ ! -f "$HOME/.forge/.env" ]; then
  cp .env.sample "$HOME/.forge/.env"
  echo "Created $HOME/.forge/.env"
fi

if command -v ollama >/dev/null 2>&1; then
  echo "Building the forge-fast model (needs: ollama pull qwen3:4b-instruct)..."
  forge setup || echo "Model build failed; run 'forge setup' after pulling the base model."
else
  echo "Ollama not found. Install it from https://ollama.com, then run: forge setup"
fi

echo
echo "Done. Run 'forge' in any project to start."
