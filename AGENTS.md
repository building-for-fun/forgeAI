## Build, Test & Lint Commands

- `npm run typecheck` - Runs TypeScript type checking (no output)
- `npm start` - Runs the TUI with Node 26+ (requires `--experimental-ffi`); `npm run dev:tui` is the same
- One-shot prompts: `npx tsx src/index.ts "prompt"` (or `forge "prompt"`)
- `npm run model:build` - Builds the forge-fast Ollama model from the Modelfile.fast
- Run a single test: `npx tsx src/test/tool-permissions.ts`

## Architecture Overview

The codebase is organized into:
- `src/` - Main source files
  - `index.ts` - Entry point for the agent
  - `agent.ts` - Creates and manages agent sessions
  - `session/` - Handles session state, context, limits, and events
  - `tools/` - Tool registry and implementations
  - `permissions/` - Permission management for tool execution
  - `instructions.ts` - Loads system prompts and agent instructions
- `src/test/` - Standalone test scripts for individual components
- `package.json` - Defines commands and dependencies

## Conventions & Gotchas

- All files use TypeScript with ESM (ES Modules)
- Node.js version 22+ is required; Node 26+ needed for TUI
- The TUI requires `--experimental-ffi` flag
- Tool execution follows a permission model: read tools are always allowed, write tools require user approval
- All tool implementations follow a consistent pattern: parse JSON args → validate with Zod → prepare → authorize → execute
- Git operations are handled through dedicated tools (git-status, git-diff)
- The system uses a plan/build mode switch in the TUI (Shift+Tab or /plan and /build)
- The agent session has built-in limits on context size and tool output
- All changes to files require explicit user approval for write operations
- The system reads AGENTS.md first, falling back to CLAUDE.md or .github/copilot-instructions.md if not found