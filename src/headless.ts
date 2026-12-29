import { readFileSync } from "node:fs";
import { ApprovalStream } from "./permissions/approval-stream";
import { DESKTOP_ALLOWED_TOOL_SET } from "./permissions/desktop-policy";
import type { WritePolicy } from "./permissions/manager";

import { runForge } from "./sdk";
import type { AgentEvent } from "./session/events";
import type { ContextTrace } from "./session/evidence";
import { resolveProfile, type AgentProfile } from "./profiles";

export type OutputFormat = "text" | "json" | "stream-json";

export type HeadlessOptions = {
  prompt: string;
  output: OutputFormat;
  yes: boolean;
  plan: boolean;
  model?: string;
  profile?: AgentProfile;
  allowedTools?: string[];
  cwd?: string;
  maxTurns?: number;
  appendSystemPrompt?: string;
  resume?: string | true;
  help: boolean;
  traceContext?: boolean;
  approvalStream?: WritePolicy;
};

export const HEADLESS_USAGE =
  "Usage:\n" +
  '  forge -p "prompt" [options]   Run once, print the result, exit\n' +
  '  forge "prompt"                Same, with text output\n' +
  "  echo prompt | forge -p        Read the prompt from stdin\n\n" +
  "Options:\n" +
  "  --output-format <text|json|stream-json>  Output format (default text)\n" +
  "  --yes, --yolo                 Auto-approve write operations\n" +
  "  --plan                        Read-only tools only\n" +
  "  --allowed-tools a,b,c         Restrict the tools the model may use\n" +
  "  --trace-context               Include context-selection metadata (no tool contents)\n" +
  "  --profile <code|general>      Select agent profile (default code)\n" +
  "  --model <name>                Override LLM_MODEL\n" +
  "  --cwd <dir>                   Run in another project directory\n" +
  "  --max-turns <n>               Cap tool-loop iterations (default 12)\n" +
  "  --append-system-prompt <txt>  Add instructions to the system prompt\n" +
  "  -c, --continue                Continue the latest session of this project\n" +
  "  --resume <id>                 Continue a saved session (id is in the JSON result)\n" +
  "  -h, --help                    Show this help\n\n" +
  "Exit codes: 0 success, 1 error, 2 bad usage.\n" +
  "Writes are denied unless --yes is given (no TTY to ask).\n";

export class UsageError extends Error {}

export function parseArgs(argv: string[]): HeadlessOptions {
  const options: HeadlessOptions = {
    prompt: "",
    output: "text",
    yes: false,
    plan: false,
    help: false,
  };
  const words: string[] = [];

  const value = (i: number, flag: string): string => {
    const next = argv[i + 1];

    if (next === undefined) {
      throw new UsageError(`${flag} needs a value`);
    }

    return next;
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const eq = arg.startsWith("--") ? arg.indexOf("=") : -1;
    const flag = eq > 0 ? arg.slice(0, eq) : arg;
    const inline = eq > 0 ? arg.slice(eq + 1) : undefined;
    const take = (): string => {
      if (inline !== undefined) return inline;
      i++;
      return value(i - 1, flag);
    };

    switch (flag) {
      case "-p":
      case "--print":
        // Optional value: `-p "prompt"` or a bare -p reading stdin.
        if (inline !== undefined) {
          words.push(inline);
        }
        break;
      case "-h":
      case "--help":
        options.help = true;
        break;
      case "--yes":
      case "--yolo":
        options.yes = true;
        break;
      case "--approval-stream": {
        const mode = take();
        if (mode !== "review" && mode !== "auto") throw new UsageError("Invalid approval stream mode");
        options.approvalStream = mode;
        break;
      }
      case "--plan":
        options.plan = true;
        break;
      case "--profile": {
        const raw = take();
        try {
          options.profile = resolveProfile(raw);
        } catch {
          throw new UsageError(`Unknown profile "${raw}". Choose code or general.`);
        }
        break;
      }
      case "--trace-context":
        options.traceContext = true;
        break;
      case "--model":
        options.model = take();
        break;
      case "--cwd":
        options.cwd = take();
        break;
      case "--append-system-prompt":
        options.appendSystemPrompt = take();
        break;
      case "-c":
      case "--continue":
        options.resume ??= true;
        break;
      case "--resume":
        options.resume = take();
        break;
      case "--max-turns": {
        const raw = take();
        const turns = Number(raw);

        if (!Number.isInteger(turns) || turns < 1) {
          throw new UsageError(`--max-turns needs a positive integer, got "${raw}"`);
        }

        options.maxTurns = turns;
        break;
      }
      case "--allowed-tools":
        options.allowedTools = take()
          .split(",")
          .map((t) => t.trim())
          .filter(Boolean);
        break;
      case "--output-format": {
        const format = take();

        if (!["text", "json", "stream-json"].includes(format)) {
          throw new UsageError(
            `Unknown output format "${format}"`
          );
        }

        options.output = format as OutputFormat;
        break;
      }
      default:
        if (arg.startsWith("--")) {
          throw new UsageError(`Unknown option ${arg}`);
        }

        words.push(arg);
    }
  }

  options.prompt = words.join(" ").trim();
  if (options.approvalStream && (options.output !== "stream-json" || options.yes || options.plan || options.prompt ||
      !options.allowedTools?.length || options.allowedTools.some(t=>!DESKTOP_ALLOWED_TOOL_SET.has(t)))) {
    throw new UsageError("Approval stream requires stream-json, framed stdin and an explicit Desktop tool allowlist; no --yes or --plan.");
  }
  return options;
}

function readStdin(): string {
  try {
    return readFileSync(0, "utf8");
  } catch {
    return "";
  }
}

/** Runs one prompt non-interactively and returns the exit code. */
export async function runHeadless(
  options: HeadlessOptions
): Promise<number> {
  const emit = (record: object): void => { process.stdout.write(JSON.stringify(record) + "\n"); };
  const approval = options.approvalStream ? new ApprovalStream(process.stdin, emit) : undefined;
  let prompt = approval ? await approval.prompt() : options.prompt;

  if (!approval && !process.stdin.isTTY) {
    const piped = readStdin().trim();

    if (piped) {
      prompt = prompt ? `${prompt}\n\n${piped}` : piped;
    }
  }

  if (!prompt) {
    approval?.close();
    console.error("Please provide a non-empty prompt.");
    return 2;
  }

  const machine = options.output !== "text";

  // Keep stdout reserved for the result when it is machine-readable.
  if (machine) {
    console.log = (...args: unknown[]) => console.error(...args);
  }

  const traces: ContextTrace[] = [];
  const modelMetrics: Extract<AgentEvent, { type: "model.finished" }>[] = [];
  const onEvent = (event: AgentEvent): void => {
    if (event.type === "model.progress") {
      if (options.output === "stream-json") emit(event);
      else {
        const state = event.phase === "waiting" ? "waiting for first chunk"
          : event.phase === "idle" ? "stream idle" : "receiving response";
        const age = event.sinceLastChunkMs === null ? "" : `, last chunk ${Math.round(event.sinceLastChunkMs / 1000)}s ago`;
        console.error(`[Forge] Model ${event.model}, iteration ${event.iteration}: ${state} (${Math.round(event.elapsedMs / 1000)}s, ${event.contentChars} content chars${age})`);
      }
      return;
    }
    if (event.type === "model.finished") {
      modelMetrics.push(event);
      if (options.output === "stream-json") emit(event);
      else if (options.output === "text" && options.traceContext) console.error("[Forge model]", JSON.stringify(event));
      return;
    }
    if (event.type === "citations.verified") {
      if (options.output === "stream-json") emit(event);
      else if (options.traceContext || event.verification.status === "incomplete") {
        console.error("[Forge citations]", JSON.stringify(event.verification));
      }
      return;
    }
    if (event.type === "response.verified") {
      if (options.output === "stream-json") emit(event);
      else if (options.traceContext || event.verification.status === "incomplete") {
        console.error("[Forge verification]", JSON.stringify(event.verification));
      }
      return;
    }
    if (event.type === "context.selected") {
      if (!options.traceContext) return;
      if (options.output === "stream-json") emit(event);
      else if (options.output === "text") console.error("[Forge context]", JSON.stringify(event.trace));
      else traces.push(event.trace);
      return;
    }
    if (options.output !== "stream-json") return;

    switch (event.type) {
      case "message.delta":
      case "message.reset":
      case "tool.started":
      case "tool.completed":
      case "notice":
        emit(event);
    }
  };

  try {
    const run = await runForge({
      prompt,
      yes: options.yes,
      writePolicy: options.approvalStream,
      onApproval: approval ? request => approval.approve(request) : undefined,
      plan: options.plan,
      model: options.model,
      profile: options.profile,
      allowedTools: options.allowedTools,
      cwd: options.cwd,
      maxTurns: options.maxTurns,
      appendSystemPrompt: options.appendSystemPrompt,
      resume: options.resume,
      onEvent,
    });

    if (options.output === "text") {
      process.stdout.write(run.result + "\n");
    } else {
      emit({
        type: "result",
        is_error: run.truncated === true,
        result: run.result,
        ...(run.finishReason ? { finish_reason: run.finishReason } : {}),
        ...(run.truncated ? { truncated: true } : {}),
        ...(run.verification ? { verification: run.verification } : {}),
        ...(run.citationVerification ? { citation_verification: run.citationVerification } : {}),
        session_id: run.sessionId,
        tools: run.tools,
        usage: run.usage,
        duration_ms: run.durationMs,
        model_metrics: run.modelMetrics,
        ...(options.traceContext && options.output === "json" ? { context_trace: traces } : {}),
      });
    }

    if (run.truncated && options.output !== "stream-json") {
      console.error("[Forge] Response incomplete: model reached its output token limit.");
    }
    return run.truncated ? 1 : 0;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : String(error);

    if (machine) {
      emit({ type: "result", is_error: true, result: message,
        model_metrics: modelMetrics,
        ...(options.traceContext && options.output === "json" ? { context_trace: traces } : {}),
      });
    } else {
      console.error(`[Forge] Fatal error: ${message}`);
    }

    return 1;
  } finally { approval?.close(); }
}
