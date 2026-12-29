import { existsSync, statSync } from "node:fs";
import { resolve } from "node:path";

import { createAgentSession } from "./agent";
import { limits } from "./session/limits";
import { startMcp, stopMcp } from "./mcp/client";
import { projectTrust } from "./permissions/trust";
import type { ApprovalHandler, WritePolicy } from "./permissions/manager";
import { DESKTOP_FILE_TOOLS } from "./permissions/approval-stream";
import { knownPermissionMode, scopedPermissionMode } from "./session/permission-context";
import type { TokenUsage } from "./session/agent-session";
import type { AgentEvent } from "./session/events";
import type { CitationVerification } from "./session/citation-verification";
import type { ChecklistVerification } from "./session/response-verification";
import { findSessionById, listSessions, newSessionId, saveSession } from "./session/store";
import { toolRegistry } from "./tools";
import { resolveProfile, type AgentProfile } from "./profiles";

export type RunOptions = {
  prompt: string;
  /** Auto-approve write operations. Without it, writes are denied. */
  yes?: boolean;
  /** Restrict writes to reviewed or trusted automatic file edits for a UI. */
  writePolicy?: WritePolicy;
  onApproval?: ApprovalHandler;
  /** Read-only tools only. */
  plan?: boolean;
  model?: string;
  profile?: AgentProfile;
  allowedTools?: string[];
  /** Project directory to run in (restored afterwards). */
  cwd?: string;
  /** Cap on tool-loop iterations (overrides FORGE_MAX_ITERATIONS). */
  maxTurns?: number;
  appendSystemPrompt?: string;
  /** Session id to resume, or true for the latest session of this project. */
  resume?: string | true;
  /** Save the conversation so it can be resumed. Default true. */
  persist?: boolean;
  onEvent?: (event: AgentEvent) => void;
};

export type RunResult = {
  result: string;
  sessionId: string;
  tools: { name: string; status: string }[];
  usage: TokenUsage;
  durationMs: number;
  finishReason?: string;
  truncated?: boolean;
  verification?: ChecklistVerification;
  citationVerification?: CitationVerification;
  modelMetrics: Extract<AgentEvent, { type: "model.finished" }>[];
};

/**
 * Runs one prompt non-interactively and resolves with the final answer.
 * Rejects on errors. This is the programmatic entry point (`forge -p` uses it).
 */
export async function runForge(options: RunOptions): Promise<RunResult> {
  const previousCwd = process.cwd();
  const previousMaxIterations = limits.maxIterations;

  if (options.cwd) {
    const dir = resolve(options.cwd);

    if (!existsSync(dir) || !statSync(dir).isDirectory()) {
      throw new Error(`--cwd is not a directory: ${dir}`);
    }

    process.chdir(dir);
  }

  try {
    if (options.writePolicy && (options.yes || options.plan || !options.allowedTools?.length ||
        options.allowedTools.some(t=>!(DESKTOP_FILE_TOOLS as readonly string[]).includes(t)))) {
      throw new Error("File-edit permission policy requires an explicit file-tool allowlist; no --yes or plan mode.");
    }
    if (options.maxTurns !== undefined) {
      if (!Number.isInteger(options.maxTurns) || options.maxTurns < 1) {
        throw new Error("maxTurns must be a positive integer");
      }

    }

    const profile = resolveProfile(options.profile ?? process.env.FORGE_PROFILE);
    const root = projectTrust().root;
    const saved = options.resume
      ? options.resume === true
        ? listSessions(root, profile)[0]
        // An explicit session ID represents one ongoing conversation. Allow
        // its agent profile to change while retaining the saved turn history.
        : findSessionById(root, options.resume)
      : undefined;

    if (options.resume && !saved) {
      throw new Error(
        options.resume === true
          ? "No saved session to continue."
          : `No saved session "${options.resume}" for this project.`
      );
    }

    const tools: RunResult["tools"] = [];
    const modelMetrics: RunResult["modelMetrics"] = [];
    let finishReason: string | undefined;
    let truncated = false;
    let verification: ChecklistVerification | undefined;
    let citationVerification: CitationVerification | undefined;

    toolRegistry.setWritePolicy(options.writePolicy);
    toolRegistry.setApprovalHandler(async (request) => {
      if (options.onApproval) return options.onApproval(request);
      if (options.yes && !options.writePolicy) return "yolo";

      console.error(
        `[Forge] Denied ${request.tool}: pass --yes to allow writes.`
      );
      return false;
    });

    for (const server of await startMcp()) {
      if (server.state === "failed") {
        console.error(
          `[Forge] MCP server "${server.name}" failed: ${server.error}`
        );
      }
    }

    try {
      const permissionContextMode = scopedPermissionMode(options.allowedTools, options.writePolicy);
      const session = createAgentSession({
        permissionContextMode,
        previousPermissionContextMode: knownPermissionMode(saved?.permissionContextMode),
        profile,
        maxTurns: options.maxTurns,
        allowedTools: options.allowedTools,
        verifyAfterEdits: options.writePolicy ? false : undefined,
        appendSystemPrompt: options.appendSystemPrompt,
        onEvent: (event) => {
          if (event.type === "tool.completed") {
            tools.push({ name: event.name, status: event.status });
          }

          if (event.type === "model.finished") modelMetrics.push(event);
          if (event.type === "response.verified") verification = event.verification;
          if (event.type === "citations.verified") citationVerification = event.verification;
          if (event.type === "turn.completed") {
            finishReason = event.finishReason;
            truncated = event.truncated === true;
          }
          options.onEvent?.(event);
        },
      });

      if (saved) session.loadState(saved.turns, saved.plan);
      if (options.model) session.setModel(options.model);
      if (options.plan) session.setMode("plan");

      const started = Date.now();
      const result = await session.send(options.prompt);
      const sessionId = saved?.id ?? newSessionId();

      if (options.persist !== false) {
        const turns = session.exportTurns();
        const first = turns[0]?.find((m) => m.role === "user");

        try {
          saveSession({
            id: sessionId,
            root,
            title:
              saved?.title ??
              (typeof first?.content === "string"
                ? first.content.replace(/\s+/g, " ").trim().slice(0, 70)
                : "(untitled)"),
            updatedAt: new Date().toISOString(),
            profile,
            permissionContextMode,
            mode: session.getMode(),
            plan: session.getPlan(),
            turns,
          });
        } catch {
          // Persistence is best effort.
        }
      }

      return {
        result,
        sessionId,
        tools,
        modelMetrics,
        usage: session.getUsage(),
        durationMs: Date.now() - started,
        ...(finishReason ? { finishReason } : {}),
        ...(truncated ? { truncated: true } : {}),
        ...(verification ? { verification } : {}),
        ...(citationVerification ? { citationVerification } : {}),
      };
    } finally {
      await stopMcp();
    }
  } finally {
    toolRegistry.setWritePolicy(undefined);
    limits.maxIterations = previousMaxIterations;
    process.chdir(previousCwd);
  }
}

export { createAgentSession } from "./agent";
export type { AgentEvent } from "./session/events";

export type { AgentProfile } from "./profiles";
