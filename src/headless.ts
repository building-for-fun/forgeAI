import { readFileSync } from "node:fs";

import { createAgentSession } from "./agent";
import { startMcp, stopMcp } from "./mcp/client";
import type { AgentEvent } from "./session/events";
import { toolRegistry } from "./tools";

export type OutputFormat = "text" | "json" | "stream-json";

export type HeadlessOptions = {
  prompt: string;
  output: OutputFormat;
  yes: boolean;
  plan: boolean;
  model?: string;
  allowedTools?: string[];
  help: boolean;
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
  "  --model <name>                Override LLM_MODEL\n" +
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
      case "--plan":
        options.plan = true;
        break;
      case "--model":
        options.model = take();
        break;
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
  let prompt = options.prompt;

  if (!process.stdin.isTTY) {
    const piped = readStdin().trim();

    if (piped) {
      prompt = prompt ? `${prompt}\n\n${piped}` : piped;
    }
  }

  if (!prompt) {
    console.error("Please provide a non-empty prompt.");
    return 2;
  }

  const machine = options.output !== "text";

  // Keep stdout reserved for the result when it is machine-readable.
  if (machine) {
    console.log = (...args: unknown[]) => console.error(...args);
  }

  const emit = (record: object): void => {
    process.stdout.write(JSON.stringify(record) + "\n");
  };

  const tools: { name: string; status: string }[] = [];
  const onEvent = (event: AgentEvent): void => {
    if (event.type === "tool.completed") {
      tools.push({ name: event.name, status: event.status });
    }

    if (options.output === "stream-json") {
      switch (event.type) {
        case "message.delta":
        case "tool.started":
        case "tool.completed":
        case "notice":
          emit(event);
      }
    }
  };

  if (options.yes) {
    toolRegistry.setApprovalHandler(async () => true);
  } else {
    // No TTY to ask; fail fast instead of hanging or silently skipping.
    toolRegistry.setApprovalHandler(async (request) => {
      console.error(
        `[Forge] Denied ${request.tool}: pass --yes to allow writes.`
      );
      return false;
    });
  }

  for (const server of await startMcp()) {
    if (server.state === "failed") {
      console.error(
        `[Forge] MCP server "${server.name}" failed: ${server.error}`
      );
    }
  }

  const started = Date.now();

  try {
    const session = createAgentSession({
      onEvent,
      allowedTools: options.allowedTools,
    });

    if (options.model) session.setModel(options.model);
    if (options.plan) session.setMode("plan");

    const result = await session.send(prompt);
    const usage = session.getUsage();

    if (options.output === "text") {
      process.stdout.write(result + "\n");
    } else {
      emit({
        type: "result",
        is_error: false,
        result,
        tools,
        usage,
        duration_ms: Date.now() - started,
      });
    }

    return 0;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : String(error);

    if (machine) {
      emit({
        type: "result",
        is_error: true,
        result: message,
        tools,
        duration_ms: Date.now() - started,
      });
    } else {
      console.error(`[Forge] Fatal error: ${message}`);
    }

    return 1;
  } finally {
    await stopMcp();
  }
}
