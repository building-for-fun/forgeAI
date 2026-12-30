# Forge Core concepts

[Documentation home](README.md) · [Current TypeScript SDK](sdk.md) · [Proposed Core architecture](core-architecture.md)

**Scope:** Conceptual guide to Forge's accepted target architecture. Unless a section says otherwise, these concepts describe the intended Core model, not APIs or runtime behavior available in v0.7.0.

Forge is a developer-first, local-first agent platform. Its CLI is the reference client; other applications should reuse the same Core behavior rather than reimplementing sessions, tool execution, context selection or permission decisions.

This guide introduces the vocabulary used in the [Core architecture proposal](core-architecture.md). For the programmatic API that exists today, use the [current TypeScript SDK guide](sdk.md).

## The mental model

The target model separates the application that interacts with a person from the runtime that performs agent work.

```mermaid
flowchart TB
    CLIENT["Application client<br/>CLI · Desktop · IDE · custom app"]
    SDK["TypeScript SDK<br/>typed integration boundary"]

    subgraph RUNTIME["ForgeRuntime · target composition boundary"]
        direction TB
        SESSION["ForgeSession"]
        WORKSPACE["WorkspaceContext"]
        TURN["TurnExecutionContext"]
        POLICY["Core policy and approval coordination"]
        TOOLS["Tools and other capabilities"]
        PROVIDERS["Provider adapters"]
        STORAGE["Storage adapters"]

        SESSION --> TURN
        SESSION --- WORKSPACE
        TURN --> POLICY
        TURN --> TOOLS
        TURN --> PROVIDERS
        SESSION --> STORAGE
    end

    CLIENT --> SDK --> RUNTIME
    RUNTIME -. "typed events and results" .-> SDK
    SDK -. "render / present" .-> CLIENT

    classDef client fill:#f7f0e5,stroke:#a9874f,color:#3a2b12
    classDef api fill:#eaf7ef,stroke:#4e8965,color:#153923
    classDef core fill:#e8f1ff,stroke:#4b77a8,color:#142b45
    class CLIENT client
    class SDK api
    class SESSION,WORKSPACE,TURN,POLICY,TOOLS,PROVIDERS,STORAGE core
```

**Boundary rule:** Core owns reusable behavior. The application owns presentation and application-specific workflows. For example, Core decides whether a tool call is allowed; the CLI or Desktop decides how to display an approval request.

## The main concepts

### Application client

A client is the user-facing application that consumes Forge. Examples include the CLI, Desktop, an IDE integration or a custom application.

A client is responsible for:
- Collecting user input and application-specific settings.
- Rendering messages, progress, tool activity and diagnostics.
- Presenting approval requests and returning the user's decision through the supported contract.
- Managing application navigation and presentation state.

A client should not duplicate agent orchestration or implement its own permission rules. Different clients should receive the same Core decisions for the same runtime context.

### ForgeRuntime

**Target model:** A runtime is the composition root and lifecycle boundary for Core services.

A runtime owns the services and mutable resources needed to perform work, such as provider clients, tool definitions and execution, policy services, MCP connections, hooks, session management, stores and diagnostics.

A runtime can own multiple sessions. It may serve sessions associated with different workspaces, while keeping each session's trust, grants and project discovery scoped to its own workspace. Separate runtimes must not share mutable registries, approval handlers or runtime-owned caches.

Creating and closing a runtime should make resource ownership explicit. Closing it should stop its work and release resources it owns.

**Current v0.7.0:** There is no public `ForgeRuntime` factory or multi-runtime isolation contract. The current SDK exposes `runForge()` and `createAgentSession()`; see [Current TypeScript SDK](sdk.md).

### WorkspaceContext

**Target model:** A workspace is explicit data describing the project context in which a session operates. It is not a process-wide working-directory switch.

A workspace context is expected to include:
- The working directory and canonical project root.
- A stable workspace identity.
- The scope used for trust and persisted grants.
- Project-level configuration and extension discovery boundaries.

A session is associated with a workspace context. Tools and other capabilities receive that context explicitly, so an operation does not have to infer its project from ambient process state.

**Current v0.7.0:** Workspace selection relies on process state. In particular, `runForge({ cwd })` temporarily calls `process.chdir()`, and project trust is cached by a module-level helper. That behavior is not equivalent to isolated workspace contexts.

### ForgeSession

**Target model:** A session is a conversation and lifecycle object owned by one runtime and associated with one workspace context.

A session owns its conversation history, selected profile and model preferences, plan/build state, usage and session lifecycle. It should support sending prompts, receiving events, cancelling active work, inspecting state, managing conversation history and resuming through a configured store.

The target concurrency rule is one active turn per session, while multiple sessions may run concurrently. Cancelling or failing one session must not mutate another.

**Current v0.7.0:** `createAgentSession()` returns an `AgentSession` that keeps conversation state in memory and provides methods such as `send()`, `clear()`, `exportTurns()` and `compact()`. Persistence for `runForge()` is handled separately by the current session-store functions.

### TurnExecutionContext

**Target model:** A turn is one unit of work started by a session sending a prompt. Its execution context carries the information needed to execute that turn without reading mutable process-wide state.

The proposed context includes:
- Runtime, session and workspace identity.
- An `AbortSignal` for cancellation.
- Effective model, profile, tool allowlist and context budget.
- Permission and approval coordination.
- Trace, diagnostics and usage collectors.

This keeps turn-specific state bounded to one execution. A turn's cancellation, pending approvals, trace or budget must not leak into another session.

### Capabilities and tools

A capability is reusable work that Core can perform on behalf of a session. Tools are one important kind of capability; other capabilities include context and retrieval services, hooks, extensions, agents and provider operations.

The target tool model separates:
- **Definition:** stable name, description and input schema.
- **Validation:** checking the supplied arguments.
- **Preparation:** generating a preview for operations that may change state.
- **Authorization:** evaluating the call under the current policy and context.
- **Execution:** applying the operation only after it is allowed.

The tool registry belongs to the runtime. A tool invocation receives an explicit execution context rather than discovering its workspace or permissions through global state.

### Policy, trust and approval

Policy is a Core responsibility. It determines whether an operation is allowed, denied or requires approval, using the applicable rules, workspace trust, grants and tool classification.

The client supplies an approval surface, not an alternate policy engine:
1. Core evaluates the requested operation.
2. When approval is required, Core creates a scoped request with the relevant preview.
3. The client presents that request to the person.
4. The client's decision is returned through the approval contract.
5. Core validates the decision and continues or rejects the operation.

The proposed design binds an approval to its originating runtime, session and turn. A client must not be able to approve an unrelated operation by sending only a tool name.

See [Safety and permissions](safety.md) for the current CLI safety behavior and the [Core architecture proposal](core-architecture.md) for the target ownership boundary.

### Providers

Providers connect Forge to model services. A provider adapter translates Forge's internal request and response contracts to a provider-specific API.

The target runtime owns provider configuration, adapter selection and client lifecycle. Public application-facing types should be Forge-owned and provider-neutral rather than requiring consumers to depend on a vendor SDK's message or tool types.

### Events

Events communicate what happens during a turn and session: model progress, message deltas, tool activity, context diagnostics, approval lifecycle, verification and completion.

**Current v0.7.0:** The SDK exposes an `AgentEvent` discriminated union through callbacks such as `onEvent`.

**Target model:** Events should have a stable, typed envelope with runtime and session identity, a sequence number and a timestamp. Ordering should be defined within a session. Consumers should be able to notice a sequence gap and recover current state through session inspection rather than depending on an unbounded event history.

The target event envelope and catalogue are design direction, not a frozen event API.

### Storage

Storage adapters preserve session and configuration data without forcing Core to depend on one persistence implementation.

The current filesystem-backed behavior under `~/.forge` remains the initial compatibility baseline. The architecture proposal identifies interfaces such as `SessionStore`, `SettingsStore`, `TrustStore`, `GrantStore` and `AuditStore` as possible ports. Introducing those interfaces does not require adding a database.

## How a turn flows

The following sequence describes the intended boundary between a client and Core. It is conceptual, not a current callable API contract.

```mermaid
sequenceDiagram
    autonumber
    participant App as Application client
    participant Runtime as ForgeRuntime
    participant Session as ForgeSession
    participant Turn as Turn context
    participant Policy as Core policy
    participant Tool as Tool capability
    participant Provider as Provider adapter

    App->>Runtime: create session with workspace
    Runtime-->>App: session
    App->>Session: send(prompt, signal)
    Session->>Turn: create isolated turn context
    Turn->>Provider: request model response
    Provider-->>Turn: response / tool request
    Turn->>Tool: validate and prepare tool call
    Tool->>Policy: authorize in session/workspace context
    alt approval required
        Policy-->>App: scoped approval request via event
        App-->>Policy: approval decision
        Policy-->>Tool: allow or deny
    else policy allows
        Policy-->>Tool: allow
    end
    Tool-->>Turn: structured result
    Turn-->>Session: typed events and final response
    Session-->>App: events and completion
```

The exact order may involve multiple model and tool iterations. The invariant is that the same Core policy path applies regardless of which client presents the approval UI.

## What exists today and what is proposed

| Concept | Current v0.7.0 implementation | Target architecture |
|---|---|---|
| Runtime | No public runtime object; the SDK entry points use shared module-level services. | Explicit `ForgeRuntime` owns mutable services and lifecycle. |
| Workspace | Ambient process cwd and cached project trust. | Explicit `WorkspaceContext` passed to execution. |
| Session | `AgentSession` holds conversation state; `runForge()` separately handles persistence. | Runtime-owned session with explicit workspace and lifecycle. |
| Turn | `AgentSession.send()` executes a prompt; some limits and services are global. | Isolated `TurnExecutionContext` for cancellation, budget, policy and trace. |
| Tools and policy | Module-level `toolRegistry` and permission manager. | Runtime-owned registry and Core policy services. |
| MCP | Module-level client manager and discovered tool state. | Runtime-owned MCP manager and connections. |
| Providers | Provider client/model state includes module-level caches and defaults. | Runtime-owned, provider-neutral adapters and client lifecycle. |
| Events | Typed `AgentEvent` callback. | Versioned, ordered event envelope with runtime/session identity. |
| Storage | File-backed functions and current `~/.forge` format. | Explicit storage ports with filesystem compatibility adapter. |
| Network API | No public local HTTP service API. | A later adapter over validated in-process contracts. |

Do not treat the target column as a list of features available in the current SDK.

## Where to go next

- To build against what ships today, follow [Current TypeScript SDK](sdk.md).
- To understand the rationale, boundaries, migration phases and acceptance criteria, read [Forge Core architecture](core-architecture.md).
- To understand current rules, approvals, trust and sandboxing, read [Safety and permissions](safety.md).
- To inspect the current implementation, start with `src/sdk.ts`, `src/agent.ts`, `src/session/agent-session.ts`, `src/tools/index.ts` and `src/permissions/trust.ts`.
