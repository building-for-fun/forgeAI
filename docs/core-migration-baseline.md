# Core migration baseline

**Baseline revision:** \`5980f05\` (after PR #21)  
**Package baseline:** Forge \`0.7.0\`, Node.js \`22+\`  
**Purpose:** Record the observable implementation and regression coverage before runtime-isolation work begins.

This is an initial Phase 0 snapshot, not a claim that every global dependency or behavior has been exhaustively characterized. The accepted [Core architecture](core-architecture.md) remains the target; this page records what the current code and offline tests actually provide.

## Current programmatic and CLI boundaries

- \`runForge()\` is the current one-shot SDK entry point and is also used by headless CLI execution.
- \`runForge({ cwd })\` changes the process working directory for the run and restores it in a \`finally\` block. Because \`process.chdir()\` is process-wide, this is not safe isolation for concurrent runs using different workspaces.
- The current SDK mutates the shared tool registry's write policy and approval handler, uses the shared model limits, and starts/stops the module-level MCP manager.
- \`createAgentSession()\` creates an in-memory \`AgentSession\`. Its system prompt, tool availability, permission checks and context sizing still depend on process cwd and module-level services.
- Session persistence for \`runForge()\` is a separate file-backed operation. \`createAgentSession()\` does not automatically persist its turn history.

See [the current SDK guide](sdk.md) for the supported v0.7.0 surface. None of these entry points currently provide independent runtime instances.

## Initial mutable-state inventory

This inventory records the most consequential ownership boundaries identified for the first migration steps. It is intentionally not a complete list of every module-level cache.

| State or resource | Current owner | Evidence and migration concern |
|---|---|---|
| Process working directory | Node.js process | \`runForge({ cwd })\` calls \`process.chdir()\`; agent construction, hooks, permission subjects and change tracking read \`process.cwd()\`. A run can affect unrelated work in the same process. |
| Project trust | Module singleton | \`projectTrust()\` caches the first \`ProjectTrust\` created from the ambient project root. Trust and grants are persisted by project root, but the active helper is not workspace-scoped. |
| Tool registry and permission handler | Module singleton | \`src/tools/index.ts\` exports one registry. Its \`PermissionManager\` holds mutable approval, write-policy, YOLO and session-grant state. |
| Context limits | Module singleton | \`src/session/limits.ts\` exports a mutable \`limits\` object and a module-level calibration map keyed by model. Different runs can update shared budgets. |
| MCP clients and discovery state | Module singleton | \`src/mcp/client.ts\` holds module-level client, status and tool-name arrays. \`startMcp()\` and \`stopMcp()\` act on that shared manager. |
| Provider clients | Module cache | \`src/providers.ts\` caches hosted clients in a module-level map keyed by provider name. \`src/llm.ts\` creates a module-level local client and captures the default model during module initialization. |
| Session todos | Module singleton | \`src/tools/todo/store.ts\` keeps one mutable todo array, cleared at the start of ordinary session turns. |
| File change history | Module singleton | \`src/session/changes.ts\` exports one \`ChangeLog\`; its operations resolve paths against the ambient cwd. |
| Hooks and extensions | Ambient workspace + trust | Hook and extension discovery use the current project trust and/or cwd to decide which project files are loaded and where hooks execute. |
| Settings and provider configuration | Files under Forge home | These are read through \`forgeHome()\`, which currently resolves from \`FORGE_HOME\` or \`~/.forge\`; the active home is process/environment scoped rather than runtime-injected. |

Immutable constants and pure helper functions are not listed as mutable state. This inventory should be expanded when a new dependency is discovered during characterization.

## Persistence compatibility baseline

The first runtime extraction should preserve the existing file-backed behavior unless a separate migration is explicitly designed and tested.

| Data | Current location and shape |
|---|---|
| Forge home | \`FORGE_HOME\` when set; otherwise \`~/.forge\`. |
| Project trust and grants | \`trust.json\`, with a \`projects\` object keyed by canonical project root; each record stores \`trusted\` and \`grants\`. |
| Saved sessions | \`sessions/<first 16 hex chars of SHA-256(project root)>/<session id>.json\`. The saved record includes \`id\`, \`root\`, \`title\`, \`updatedAt\`, optional \`profile\` and \`permissionContextMode\`, \`mode\`, \`plan\` and \`turns\`. |
| User settings | \`settings.json\` with optional model, plan/build model, theme and vision model values. |
| User providers | \`providers.json\`, with provider entries under \`providers\`. |

Session files are written with mode \`0600\`. The session store filters records by the exact root and optionally by profile; an explicitly selected session ID is resolved within the root without filtering by profile. These details are compatibility behavior, not an endorsement of the current storage implementation.

## Existing offline regression coverage

The default \`npm test\` runner launches each offline test file in its own Node process, sets an isolated \`FORGE_HOME\`, and excludes the live Ollama/session/stream/benchmark scripts.

| Test | Existing coverage relevant to Core migration |
|---|---|
| \`src/test/headless.ts\` | CLI argument parsing, supported output modes, workspace and session flags, and invalid options. |
| \`src/test/sdk.ts\` | SDK validation errors and cleanup of cwd/iteration limits after failed calls. It also exercises a failure after a valid \`cwd\` switch. |
| \`src/test/sdk-integration.ts\` | Successful \`runForge()\` execution against a local streaming provider stub, typed completion metrics, and the persisted v0.7.0 session record. |
| \`src/test/session-lifecycle.ts\` | One active turn per session, cancellation outcome and retry after cancellation; a second session continues independently. |
| \`src/test/session-store.ts\` | Persistence partitioning by project root/profile, ordering, lookup, and in-memory session history/compaction. |
| \`src/test/core-compatibility.ts\` | Reads version-pinned v0.7.0 trust and session fixtures before any storage-interface migration. |
| \`src/test/tool-permissions.ts\` | Independent \`ToolRegistry\`/\`PermissionManager\` instances, project trust and persisted grant scope. |
| \`src/test/safety.ts\` | Permission rules, trust-sensitive decisions, audit behavior and sandbox policy. |
| \`src/test/mcp.ts\` | One configured MCP lifecycle, tool registration/execution, failure reporting, idempotent start and repeated shutdown. |
| \`src/test/providers.ts\` | Provider configuration, credential forwarding and a local HTTP test server for provider model discovery/completions. |
| \`src/test/session-context.ts\` | Context-budget selection, preservation of history and complete tool-call exchanges. |
| \`src/test/parallel-agents.ts\` | Bounded parallel subagent helper behavior; this is not a test of concurrent Forge sessions or runtime isolation. |

The live \`src/test/agent-session.ts\` test is excluded from the default offline runner because it depends on a model server. The new lifecycle and SDK integration tests use a local provider stub and remain part of the default offline suite.

## Remaining characterization gaps

- The known cross-workspace limitation of concurrent \`runForge({ cwd })\` calls remains documented, not supported. Do not treat process-wide cwd switching as workspace isolation.
- MCP coverage still characterizes one module-level manager; independently owned MCP managers belong to runtime extraction and are not implemented by this test-only change.
- Revisit this inventory whenever a new provider, hook, extension, background-task, LSP, graph or retrieval cache is discovered during the refactor.

## Phase 0 exit criteria

Phase 0 is complete only when the current SDK/CLI success and failure paths, persistence compatibility, cancellation/session lifecycle and the relevant shared-state boundaries have deterministic regression coverage. This PR closes the deterministic SDK success-path, session cancellation and v0.7.0 persistence-fixture gaps; it does not establish multi-runtime or cross-workspace isolation.
