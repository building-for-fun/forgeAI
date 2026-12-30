# Current TypeScript SDK

[Documentation home](README.md) · [Headless CLI](headless.md) · [Core architecture proposal](https://github.com/building-for-fun/forgeAI/pull/17)

**Status:** Current implementation reference for Forge v0.7.0. This page documents the SDK that exists today; it is not the proposed future Forge Core API.

The current SDK provides a programmatic, in-process way to run Forge prompts and to create a lower-level agent session. The primary entry point is `runForge()`, which is also used by the headless CLI.

## Package and runtime

The package is named `@building-for-fun/forge`, uses ECMAScript modules and exports its SDK from `src/sdk.ts`. The package declares Node.js 22 or newer. Because the exported entry point is TypeScript source, consumers need a TypeScript-aware runtime/loader such as `tsx`.

When the package is available to your project, import it by its package name:

```ts
import {
  runForge,
  type AgentEvent,
  type RunOptions,
} from "@building-for-fun/forge";
```

Run a TypeScript integration script with `tsx`, for example:

```sh
npx tsx example.ts
```

Provider configuration is read from the same Forge configuration used by the CLI. See [Configuration and models](user-guide/model-configuration.md).

## One-shot execution with `runForge()`

Use `runForge()` to submit one prompt and receive the final answer plus execution metadata.

```ts
import {
  runForge,
  type AgentEvent,
  type RunOptions,
} from "@building-for-fun/forge";

const options: RunOptions = {
  prompt: "Summarize src/sdk.ts",
  plan: true, // read-only tools only
  maxTurns: 6,
  onEvent(event: AgentEvent) {
    if (event.type === "tool.completed") {
      console.log(`${event.name}: ${event.status}`);
    }
  },
};

const run = await runForge(options);

console.log(run.result);
console.log(`Session: ${run.sessionId}`);
console.log(run.usage);
```

On success, the call resolves with a `RunResult`. Runtime and validation errors can reject the promise, so applications should handle failures with `try/catch`.

### RunOptions

| Option | Type | Behavior |
|---|---|---|
| `prompt` | `string` (required) | Prompt to execute. Must not be empty. |
| `plan` | `boolean` | Use plan mode with read-only tools. |
| `yes` | `boolean` | Auto-approve write operations. Use only in a workspace where unattended writes are intended. |
| `onApproval` | `ApprovalHandler` | Handle write approval requests in the calling application. Without this or `yes`, write requests are denied. |
| `model` | `string` | Override the selected model for this run. |
| `profile` | `"code" \| "general"` | Select the coding or general-purpose profile. Defaults to `FORGE_PROFILE` or `code`. |
| `allowedTools` | `string[]` | Restrict the tools offered to the agent. |
| `cwd` | `string` | Run against another existing directory. The SDK temporarily changes the process working directory and restores it after the run. |
| `maxTurns` | `number` | Positive integer cap on agent iterations; overrides `FORGE_MAX_ITERATIONS`. |
| `appendSystemPrompt` | `string` | Append extra instructions to the system prompt. |
| `resume` | `string \| true` | Resume a session by ID, or use `true` for the latest saved session in the current project/profile. |
| `persist` | `boolean` | Save the conversation for later resume. Defaults to `true`; set `false` to skip persistence. |
| `onEvent` | `(event: AgentEvent) => void` | Receive typed execution and diagnostic events. |
| `writePolicy` | `"review" \| "auto"` | Specialized restricted write policy for Desktop-style integrations. It requires an explicit allowlist from the Desktop-supported tool set and cannot be combined with `yes` or `plan`; ordinary SDK consumers should omit it. |

The `onApproval` callback receives an approval request with the tool name and preview (and optional heading, hint and editable text). It should connect to a real approval surface. Return `true` to approve the request or `false` to deny it. The underlying permission manager also supports `"always"`, `"yolo"` and an edited-command decision; these should only be exposed when the calling application intentionally supports those semantics. Explicit deny/ask rules and Core permission checks are not bypassed by the callback.

### RunResult

`runForge()` returns:

| Field | Meaning |
|---|---|
| `result` | Final answer text. |
| `sessionId` | ID used to resume the saved conversation. |
| `tools` | Tool names and their execution status for this run. |
| `usage` | Token totals: `promptTokens`, `completionTokens` and `lastPrompt`. |
| `durationMs` | Elapsed run time in milliseconds. |
| `finishReason` | Provider finish reason, when available. |
| `truncated` | Present when the response was truncated by the model output limit. A truncated response is incomplete. |
| `verification` | Checklist response verification, when the request uses that verifier. |
| `citationVerification` | Citation verification report, when applicable. |
| `modelMetrics` | Per-iteration model timing and token metrics. |

A run may return a partial answer with `truncated: true`. Treat it as incomplete rather than a successful final response.

### Events

The `onEvent` callback receives the `AgentEvent` discriminated union exported by the SDK. Current event types include:

| Event | Purpose |
|---|---|
| `iteration.started` | An agent iteration begins. |
| `model.progress` | Model request progress, including waiting, streaming or idle details. |
| `model.finished` | One model iteration completed, with metrics. |
| `message.delta`, `message.end`, `message.reset` | Streaming assistant message lifecycle. |
| `tool.started`, `tool.completed` | Tool execution lifecycle and status. |
| `notice` | A user-visible runtime notice. |
| `context.selected` | Context-selection trace metadata. |
| `todos.updated` | Current task checklist. |
| `response.verified` | Checklist response verification report. |
| `citations.verified` | Citation verification report. |
| `turn.completed` | Turn completion, finish reason and truncation state. |

The event payloads are defined in `src/session/events.ts`. Treat event names and payloads as the current v0.7.0 contract and check the source when upgrading.

## Lower-level sessions with `createAgentSession()`

The SDK also exports `createAgentSession()` for callers that need direct access to an in-memory agent session rather than the one-shot `runForge()` wrapper.

```ts
import { createAgentSession } from "@building-for-fun/forge";

const session = createAgentSession({
  profile: "code",
  maxTurns: 6,
  onEvent: (event) => {
    if (event.type === "message.delta") {
      process.stdout.write(event.text);
    }
  },
});

const answer = await session.send("Explain the entry point of this project.");
console.log(answer);
```

The returned `AgentSession` currently exposes methods including:

- Model and mode access: `getModel()`, `setModel()`, `getProfile()`, `getMode()`, `setMode()`.
- Session state: `getPlan()`, `getToolNames()`, `getTurnCount()`, `getUsage()`, `getStats()`.
- Conversation management: `clear()`, `exportTurns()`, `loadState()`, `truncateTurns()`, `compact()`.
- Execution: `send(prompt, signal?, attachments?)`.

Unlike `runForge()`, `createAgentSession()` does not automatically save or restore the conversation. The caller owns any persistence of exported turns and the lifecycle of this in-memory object.

## Current limitations and Core direction

**Current implementation · v0.7.0**

The current SDK is an early in-process integration surface, not yet an isolated runtime platform:

- `runForge({ cwd })` temporarily calls `process.chdir()`. This is process-wide state, not a workspace setting isolated to that call.
- The SDK currently uses module-level tool registry, permission state, model limits and MCP client management. Concurrent calls can therefore interfere with one another.
- `createAgentSession()` also uses the current process workspace and shared registries; it does not create an independently configured runtime.
- There is no public `ForgeRuntime` factory, multi-runtime isolation contract or local HTTP service API in this version.

For now, prefer sequential `runForge()` calls in one process and do not use it to execute concurrent jobs against different workspaces. If concurrent or multi-workspace execution is a requirement, use separate processes until runtime isolation is implemented.

The [Core architecture proposal](https://github.com/building-for-fun/forgeAI/pull/17) describes a future direction for instance-scoped runtimes, sessions, policy and provider ownership. It is a proposal under review, not functionality exposed by the current SDK. This page will be updated when those public contracts are implemented and accepted.
