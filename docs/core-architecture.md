# Forge Core — Architecture Principles and Technical Direction

**Status:** Proposed target architecture — not yet implemented; subject to review and refinement.  
**Date:** 2026-12-30  
**Baseline:** Forge CLI v0.7.0, after the Desktop preview work began

## 1. Product direction

Forge is a **developer-first agent platform**.

Its primary product is a reusable, local-first agent runtime and developer-facing API. The CLI is the first-class reference client and the main way the Core is developed, exercised and validated. Desktop, web, IDE integrations and custom applications are separate consumers of the same Core capabilities.

The product relationship is:

```mermaid
flowchart TB
    subgraph CORE["Forge Core · modular monolith"]
        direction TB
        RUNTIME["Runtime lifecycle & orchestration"]
        SESSION["Agents & sessions"]
        CONTEXT["Context & retrieval"]
        PROVIDERS["Model/provider adapters"]
        CAPABILITIES["Tools, agents & extensions"]
        POLICY["Permissions, trust & audit"]
        EVENTS["Typed events & diagnostics"]

        RUNTIME --> SESSION
        SESSION --> CONTEXT
        SESSION --> PROVIDERS
        SESSION --> CAPABILITIES
        SESSION --> POLICY
        SESSION --> EVENTS
    end

    SDK["Public TypeScript SDK"]
    TRANSPORT["Future local service adapter"]
    CLI["CLI · reference client"]
    DESKTOP["Desktop · future client"]
    IDE["IDE integrations"]
    APPS["Custom applications & automation"]

    CORE --> SDK
    SDK --> CLI
    SDK --> DESKTOP
    SDK --> IDE
    SDK --> APPS
    SDK -. "same contracts, separate process" .-> TRANSPORT
    TRANSPORT -. "HTTP / event stream" .-> DESKTOP
    TRANSPORT -. "HTTP / event stream" .-> APPS

    classDef core fill:#e8f1ff,stroke:#4b77a8,color:#142b45
    classDef api fill:#eaf7ef,stroke:#4e8965,color:#153923
    classDef client fill:#f7f0e5,stroke:#a9874f,color:#3a2b12
    class RUNTIME,SESSION,CONTEXT,PROVIDERS,CAPABILITIES,POLICY,EVENTS core
    class SDK,TRANSPORT api
    class CLI,DESKTOP,IDE,APPS client
```

**Product rule:** Core owns reusable behavior. Applications own presentation and application-specific workflows.

Examples:
- Session lifecycle belongs in Core; rendering a session in a terminal belongs in the CLI.
- Tool execution and permission evaluation belong in Core; displaying an approval dialog belongs in the client.
- Context selection belongs in Core; presenting context traces in an inspector belongs in an application.
- Provider selection and request execution belong in Core; model-picker UI belongs in an application.

## 2. Goals and non-goals

### Goals

1. Make the agent runtime usable from more than one application without duplicating orchestration.
2. Support multiple independent runtimes and sessions in one Node.js process.
3. Keep permissions, trust, audit and approval semantics consistent across every client.
4. Provide a stable, typed TypeScript SDK before introducing a process/network API.
5. Keep the CLI as a reliable, fully supported Core consumer.
6. Preserve Forge's local-first and model/provider-agnostic direction.
7. Allow future transports and applications without coupling the runtime to a UI or transport.

### Non-goals for this phase

- Splitting the repository into multiple npm packages.
- Building microservices or a cloud-hosted control plane.
- Exposing a public internet-facing API.
- Rebuilding or packaging Desktop.
- Building a plugin marketplace.
- Replacing the current agent, retrieval or tool implementations wholesale.
- Promising a fixed release-number mapping before scope and migration effort are reviewed.

## 3. Architectural principles

### 3.1 Modular monolith first

Keep one TypeScript codebase and one deployable runtime. Establish explicit internal module boundaries and dependency contracts before considering package or process boundaries.

The Core should be independently consumable in-process. A local service can be added later as an adapter around the same public contracts.

### 3.2 Explicit composition, no hidden runtime singletons

A runtime instance is the composition root for its mutable dependencies. Core services receive dependencies through constructors or explicit context objects.

Avoid mutable module-level state for:
- Tool registries and permission handlers.
- Active workspace or project trust.
- MCP client pools and discovered MCP tools.
- Provider clients and selected model state.
- Context budgets and model calibration caches.
- Session-local todos, changes, traces and background tasks.
- Runtime hooks and extension state.

Immutable constants and stateless pure helpers may remain module-scoped.

### 3.3 Workspace is data, not process state

Resolve the process working directory once when creating a default workspace context. Do not use `process.chdir()` to switch the runtime between projects.

A workspace context should carry at least:
- Working directory.
- Canonical project root (Git root when applicable).
- Workspace identity.
- Trust and grants scope.
- Project-level configuration and extension discovery scope.

Every tool invocation receives its workspace context explicitly.

### 3.4 Session and turn isolation

A runtime may own many sessions. A session owns its conversation, selected profile, model preferences, plan/build state, usage, and lifecycle. A turn owns its cancellation signal, context budget, trace and pending approvals.

Initial concurrency contract:
- One active turn per session.
- Multiple sessions may run concurrently.
- Cancelling or failing one session must not mutate another.
- Runtime shutdown stops all work and closes runtime-owned resources.
- A session is associated with an explicit workspace context; switching workspace is an explicit operation, not an ambient process change.

### 3.5 One policy engine for every client

Authorization is performed by Core, not by the CLI or Desktop.

Clients may provide approval surfaces through an approval handler or transport response, but cannot grant themselves extra capabilities. Deny/ask/allow rules, trust checks, tool policies and audit recording remain inside Core.

### 3.6 Transport-neutral contracts

The Core must not depend on terminal rendering, Tauri, browser APIs, HTTP request objects or a specific event transport.

The SDK exposes typed methods and typed events. A future local API maps those contracts to HTTP and streaming; it does not reimplement agent behavior.

### 3.7 Provider-neutral public types

Do not expose OpenAI SDK message/tool types as the long-term public application contract. Normalize messages, content blocks, tool definitions, model references, usage and errors behind Forge-owned types. Provider adapters translate to provider-specific request/response formats.

### 3.8 Compatibility before cleanup

Preserve existing CLI behavior while moving implementation behind Core contracts. Existing exports such as `runForge()` should remain as compatibility facades during migration.

## 4. Current-state assessment

The repository already contains most functional building blocks, but their ownership is not yet instance-scoped.

| Area | Current implementation | Architectural concern |
|---|---|---|
| Agent construction | `src/agent.ts` creates `AgentSession` and reads process cwd, project trust, instructions, repository map and graph state | Session construction implicitly depends on ambient process/workspace state |
| Session execution | `src/session/agent-session.ts` owns turns and orchestration | It imports the global tool registry, global limits, global todos, provider resolution, hooks and process environment |
| SDK | `src/sdk.ts` exposes `runForge()` and `createAgentSession()` | `runForge()` changes process cwd, mutates global limits and tool-registry policy, and starts/stops the module-level MCP client manager |
| Tools | `src/tools/index.ts` creates one registry and registers built-ins | Registry and permission manager are process-global; approvals and write policy are mutable shared state |
| Providers | `src/providers.ts` caches provider clients in a module-level map; `src/llm.ts` creates a module-level local client and model | Provider configuration/client lifecycle is not owned by a runtime instance |
| Trust | `src/permissions/trust.ts` caches the current project trust object on first access | The project root is selected from ambient cwd and reused globally |
| MCP | `src/mcp/client.ts` maintains module-level clients, statuses and tool names | Multiple runtimes cannot independently connect, register, report and close MCP servers |
| Context budgets | `src/session/limits.ts` exports mutable global limits and a module-level calibration cache | Model-specific calibration and request budgets can bleed across concurrent sessions |
| Session storage | `src/session/store.ts` exposes file-backed functions keyed by project root | Storage is not yet an injected runtime/session dependency |
| Hooks and extensions | Hook/extension loading discovers project and user files through global workspace/trust helpers | Scope, trust and lifecycle need explicit ownership |
| Events | `src/session/events.ts` defines a useful typed event union | Events are session callbacks today; a stable envelope/sequence contract is not yet defined |

This assessment is not a request to rewrite all these modules at once. It identifies the dependencies that must be made explicit as Core is extracted.

## 5. Target component model

### 5.1 ForgeRuntime

`ForgeRuntime` is the composition root and lifecycle boundary.

It owns:
- Runtime configuration and environment snapshot.
- Provider registry and provider client cache.
- Tool definitions/registry and tool executor.
- Permission service, trust-store access and audit writer.
- Session manager and configured session store.
- Context/retrieval services and per-runtime caches.
- Extension and MCP manager.
- Hook runner.
- Runtime-scoped event and diagnostic infrastructure.

Suggested public lifecycle:

```ts
const runtime = await createForgeRuntime({
  config: {
    defaultModel: "ollama/forge-fast",
    profile: "code",
  },
  workspace: {
    cwd: process.cwd(),
  },
});

try {
  const session = await runtime.sessions.create({
    profile: "code",
  });

  session.on("event", (event) => {
    // Render or forward typed Forge events.
  });

  await session.send("Explain this project.");
} finally {
  await runtime.close();
}
```

The example is illustrative, not a frozen API signature. The first SDK design review must settle exact naming, async initialization and workspace binding.

A runtime may serve sessions from more than one workspace. Each session has an explicit workspace context. Runtime-level defaults and provider configuration may be shared, but workspace trust, grants and project discovery are scoped to the session workspace.

The ownership boundary should look like this:

```mermaid
flowchart TB
    subgraph PROCESS["One Node.js process"]
        subgraph R1["ForgeRuntime A"]
            A_SERVICES["Provider registry · tool registry · policy engine · MCP manager"]
            A1["Session A1"]
            A2["Session A2"]
            WA["Workspace A"]
            WB["Workspace B"]
            A_SERVICES --> A1
            A_SERVICES --> A2
            A1 --- WA
            A2 --- WB
        end

        subgraph R2["ForgeRuntime B"]
            B_SERVICES["Independent providers · tools · policies · MCP manager"]
            B1["Session B1"]
            WC["Workspace C"]
            B_SERVICES --> B1
            B1 --- WC
        end
    end

    A_SERVICES -.-|"No shared mutable state"| B_SERVICES

    classDef runtime fill:#e8f1ff,stroke:#4b77a8,color:#142b45
    classDef session fill:#eaf7ef,stroke:#4e8965,color:#153923
    classDef workspace fill:#f7f0e5,stroke:#a9874f,color:#3a2b12
    class A_SERVICES,B_SERVICES runtime
    class A1,A2,B1 session
    class WA,WB,WC workspace
```

Each runtime owns its mutable services. Sessions within a runtime share runtime-level services where appropriate, but retain their own conversation, turn state, cancellation and workspace association. Separate runtimes do not share mutable registries, approval handlers or caches.

### 5.2 ForgeSession

A session is a durable conversation/lifecycle object owned by one runtime.

Expected responsibilities:
- Send a prompt and optional attachments.
- Subscribe to typed events.
- Cancel the active turn.
- Read and update its profile/model/mode where permitted.
- Read session state, usage and context statistics.
- Clear, compact or rewind conversation state.
- Resume from a configured session store.
- Close independently.

A session must not own terminal prompts or UI state. Approval is requested through a Core approval contract and answered by the client.

### 5.3 TurnExecutionContext

Each send operation receives a bounded context containing:
- Runtime and session IDs.
- Workspace context.
- AbortSignal.
- Effective model and context budget.
- Effective profile and tool allowlist.
- Permission/approval coordinator.
- Trace and usage collectors.

This is passed into provider, context and tool execution paths instead of reading process-wide mutable values.

### 5.4 Capability and tool system

Keep one tool contract for built-in and external tools.

A tool definition describes:
- Stable name and description.
- Provider-neutral input schema.
- Read/write/execute classification.
- Validation.
- Optional preview/preparation.
- Execution handler.
- Optional affected-resource and permission-key metadata.

A tool handler receives an explicit execution context. It must not infer its workspace from `process.cwd()` or close over a global permission manager.

The registry owns definitions; authorization and execution are evaluated against the current session/turn context. This separates a reusable tool catalog from per-session permissions.

Profiles are capability policies over registered tools, not separate agent implementations.

### 5.5 Permission and approval contracts

Core owns:
- Rule evaluation and precedence.
- Workspace trust and persisted grants.
- Effective tool policy.
- Approval request creation and validation.
- Audit decisions and outcomes.

The application provides an approval adapter:
- In-process SDK: callback/handler.
- CLI: terminal approval UI.
- Desktop: native approval dialog.
- Future API: request event plus an authenticated response carrying an opaque approval ID.

Approval IDs are bound to the originating runtime/session/turn and expire on cancellation, timeout or completion. A client cannot approve an arbitrary tool call by sending a tool name alone.

The same policy path applies regardless of client:

```mermaid
sequenceDiagram
    autonumber
    participant Client as Application client
    participant Session as ForgeSession
    participant Agent as Agent runtime
    participant Tools as Tool executor
    participant Policy as Core policy engine
    participant Approval as Client approval adapter

    Client->>Session: send(prompt, signal)
    Session->>Agent: execute turn with explicit context
    Agent->>Tools: invoke tool(name, args, context)
    Tools->>Policy: authorize(tool, args, workspace, session)

    alt Read-only or policy auto-approved
        Policy-->>Tools: allow
    else Approval required
        Policy-->>Approval: approval request + scoped ID
        Approval-->>Client: display preview
        Client-->>Approval: approve / reject
        Approval->>Policy: resolve scoped approval ID
        Policy-->>Tools: allow or deny
    end

    alt Allowed
        Tools->>Tools: execute operation
        Tools-->>Agent: structured result
        Agent-->>Session: typed events + response
        Session-->>Client: stream events / completion
    else Denied
        Tools-->>Agent: rejected result
        Agent-->>Session: typed denial event
        Session-->>Client: stream events / response
    end
```

### 5.6 Provider layer

A runtime owns provider configuration and client lifecycle. Sessions select model references through Core.

Public provider contracts should cover:
- Provider/model discovery.
- Model capabilities (context, image input, tool calling, streaming).
- Request execution and streaming.
- Usage and latency metrics.
- Typed provider errors and cancellation.

Provider adapters translate to OpenAI-compatible or other provider-specific APIs internally. Provider client caches must be runtime-scoped or otherwise immutable and concurrency-safe.

### 5.7 Context and memory layer

Keep the current context/retrieval work reusable behind explicit interfaces.

Separate:
- Conversation history: session-scoped.
- Workspace/project context: workspace-scoped.
- User-level preferences/knowledge: runtime/user configuration scope.

Retrieval interfaces should support lexical and optional semantic strategies without exposing SQLite, embedding-provider or ranking implementation details in the application API. Experimental retrieval flags should be captured as explicit runtime configuration rather than read unpredictably from process environment during every turn.

### 5.8 Storage ports

Core should depend on interfaces, with current filesystem storage as the default adapter.

Initial ports to consider:
- SessionStore.
- SettingsStore.
- ProviderConfigStore / SecretProvider.
- TrustStore and GrantStore.
- AuditStore.
- WorkspaceContextIndexStore.

Do not introduce a database solely for abstraction. Preserve the current `~/.forge` file-backed behavior while enabling in-memory stores for tests and alternate adapters for future clients.

## 6. Public SDK boundary

The SDK should expose a small, stable surface. Internal implementation modules remain private.

Candidate top-level surface:

```ts
export {
  createForgeRuntime,
  type ForgeRuntime,
  type ForgeRuntimeOptions,
  type ForgeConfig,
  type ForgeSession,
  type ForgeSessionOptions,
  type ForgeEvent,
  type ForgeTool,
  type ApprovalRequest,
  type ApprovalDecision,
  type ProviderConfig,
};
```

The API should make the common path straightforward:
1. Create runtime.
2. Create/resume session.
3. Subscribe to events.
4. Send/cancel.
5. Close session/runtime.

Advanced extension points (custom tools, providers, stores and transports) should be explicit, typed and documented. Do not expose the complete internal object graph as public API.

### Event contract

Existing `AgentEvent` types are a useful starting point. For cross-client use, wrap events in a stable envelope:

```ts
type ForgeEventEnvelope<TType extends string, TData> = {
  version: 1;
  runtimeId: string;
  sessionId: string;
  sequence: number;
  timestamp: string;
  type: TType;
  data: TData;
};
```

The exact event catalogue should cover turn lifecycle, message deltas/resets, model progress/metrics, tool start/completion, approval requested/resolved, context diagnostics, verification and errors.

Events must be ordered within a session. Consumers should be able to detect a sequence gap and recover state through session inspection rather than relying on an unbounded event history.

## 7. Future local service API

A process API is a later adapter, not the first Core milestone.

When justified, start with a local-only service:
- Bind to loopback by default.
- Require an unguessable per-process/session credential.
- Validate Origin/Host and protect state-changing routes against cross-origin requests.
- Never expose provider secrets or raw environment variables.
- Scope every session, approval and workspace to an authenticated client.
- Provide cancellation, bounded streaming, request limits and graceful shutdown.
- Keep remote/network exposure explicitly opt-in and separately threat-modelled.

SSE is a reasonable first transport for server-to-client event streaming; HTTP endpoints can handle creation, messages, cancellation and approval responses. WebSocket support should be added only if bidirectional streaming needs justify it.

Candidate route families (not a committed API):
- Runtime health/capabilities.
- Session create/list/inspect/close.
- Session message submission.
- Session event stream.
- Turn cancellation.
- Approval response.
- Provider/model discovery.

No endpoint should duplicate Core business logic.

## 8. Migration strategy

Refactor incrementally. Do not replace the agent loop or retrieval engine as part of Core extraction.

### Phase 0 — Characterize behavior

- Add or identify tests for current CLI flows and SDK semantics.
- Inventory every mutable module singleton and ambient `process.env` / `process.cwd()` dependency.
- Record current persistence formats and compatibility requirements.
- Identify global stores not yet included in this draft (background processes, change history, LSP, graph and embedding caches).

### Phase 1 — Introduce explicit runtime context

- Define `ForgeRuntimeOptions`, `RuntimeContext` and `WorkspaceContext`.
- Capture environment/config once during initialization.
- Pass workspace and runtime context into prompt construction, trust, tools, hooks, MCP and context services.
- Remove `process.chdir()` from SDK execution.

### Phase 2 — Scope mutable dependencies

- Make tool registry and permission coordinator runtime-owned.
- Make MCP managers runtime-owned.
- Make provider clients and context-budget calibration runtime-scoped.
- Make todos, traces and change state session/turn-scoped where appropriate.
- Inject stores instead of calling module-level persistence functions directly.

### Phase 3 — Formalize runtime and session APIs

- Introduce `ForgeRuntime` and `ForgeSession` facades.
- Add explicit lifecycle and cancellation.
- Define stable event and approval contracts.
- Preserve `runForge()` and existing session exports as compatibility wrappers.

### Phase 4 — Make CLI the reference consumer

- Have the CLI/TUI create and own a runtime.
- Move terminal input, rendering and terminal approval prompts to the CLI adapter.
- Keep command semantics and existing configuration/session compatibility.
- Run existing regression and evaluation suites against the refactored CLI.

### Phase 5 — Prove multi-client readiness

- Run two runtimes concurrently with different workspaces, providers, tool sets and trust state.
- Run multiple sessions concurrently in one runtime.
- Demonstrate cancellation and approvals are isolated.
- Build a small second consumer using only the public SDK; no imports from CLI/TUI modules.

### Phase 6 — Add a local API transport

Only after the in-process API has been validated by the CLI and a second consumer. Implement the server as an adapter over the same runtime/session interfaces.

## 9. Architecture acceptance criteria

Core extraction is not complete until these behaviors are tested:

1. Two runtimes can execute concurrently in one Node.js process without sharing workspace, trust, provider selection, tool policy, approval handler or context budget.
2. One runtime can own sessions associated with different workspaces without cwd mutation.
3. Two sessions can run concurrently; cancelling one does not stop or alter the other.
4. An approval request can only be resolved by the correct runtime/session/turn and cannot be replayed.
5. MCP connections and discovered tools are isolated by runtime and are closed by that runtime.
6. Provider configuration and client lifecycle do not leak credentials or mutable request state across runtimes.
7. Session persistence can be exercised with both filesystem and in-memory test stores.
8. Existing CLI workflows, permission semantics and release/evaluation suites remain green.
9. A second application can create sessions, stream events and handle approvals using only the public SDK.
10. Public SDK types do not require consumers to import CLI, TUI or provider-vendor implementation types.

## 10. Decisions to settle during detailed design

The following decisions remain intentionally open:

- Whether a runtime is created per application process or per logical application workspace; recommendation: one runtime may host multiple workspace-bound sessions.
- Whether provider configuration is snapshotted at runtime creation or hot-reloaded through an explicit API; recommendation: snapshot by default, with explicit refresh.
- Whether public session methods are event-emitter based, callback based or expose an async event iterator; recommendation: async iterator plus optional callback adapter.
- Whether the first custom-tool API accepts in-process handlers only; recommendation: yes, keep it simple before defining remote extension execution.
- How to handle global/user configuration versus project configuration precedence.
- Which existing experimental environment flags become supported typed configuration options.
- When a separate `@building-for-fun/forge-core` package is warranted; recommendation: only after a second consumer demonstrates a real release/package boundary.

## 11. Release planning

Do not assign the Core phases to specific semver releases yet. First estimate the migration and define compatibility boundaries. Release numbers should represent coherent, usable milestones (runtime extraction, public SDK, then transport), not arbitrary module refactors.

The v0.7.0 CLI remains the behavioral baseline until the Core-backed CLI passes regression validation. Desktop remains a future consumer; it does not drive Core design or block CLI/Core progress.

## 12. Source references

- `src/agent.ts` — current agent/session construction and workspace-dependent prompt composition.
- `src/session/agent-session.ts` — current session execution loop and its ambient dependencies.
- `src/sdk.ts` — current one-shot programmatic entry point.
- `src/tools/index.ts`, `src/tools/registry.ts` — global registry and permission pipeline.
- `src/permissions/manager.ts`, `src/permissions/trust.ts` — permission evaluation and project trust.
- `src/providers.ts`, `src/llm.ts` — provider resolution and clients.
- `src/mcp/client.ts` — MCP client lifecycle.
- `src/session/events.ts` — existing typed event union.
- `src/session/store.ts` — current file-backed session persistence.
- `docs/todo.md` — pre-existing CLI, SDK, safety and agent-capability backlog.
