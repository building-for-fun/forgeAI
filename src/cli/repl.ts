/**
 * Plain readline chat UI. Used when the OpenTUI interface is unavailable
 * (Node < 26) or requested with `forge --repl` / FORGE_UI=repl.
 */
import { createInterface, type Interface } from "node:readline";
import { fileURLToPath } from "node:url";

import { AGENT_TOOLS } from "../agent-tools";
import { createAgentSession } from "../agent";
import { mcpToolNames, startMcp, stopMcp } from "../mcp/client";
import type { ApprovalDecision, ApprovalRequest } from "../permissions/manager";
import { projectTrust } from "../permissions/trust";
import { sandboxStatus } from "../security/sandbox";
import { changeLog } from "../session/changes";
import type { AgentEvent } from "../session/events";
import {
  listSessions,
  newSessionId,
  saveSession,
  type SavedSession,
} from "../session/store";
import { checkEnvironment } from "../setup";
import { toolRegistry } from "../tools";
import { runUserShell, shellContext } from "../shell-passthrough";
import { expandMentions, listProjectFiles } from "../tui/files";

const color = (code: number) => (text: string): string =>
  process.stdout.isTTY && !process.env.NO_COLOR
    ? `\x1b[${code}m${text}\x1b[0m`
    : text;

export const dim = color(2);
const red = color(31);
const green = color(32);
const cyan = color(36);
const yellow = color(33);
const bold = color(1);

/** Colors a unified diff; other text passes through unchanged. */
export function colorDiff(text: string): string {
  return text
    .split("\n")
    .map((line) => {
      if (line.startsWith("+++") || line.startsWith("---")) return dim(line);
      if (line.startsWith("@@")) return cyan(line);
      if (line.startsWith("+")) return green(line);
      if (line.startsWith("-")) return red(line);
      return line;
    })
    .join("\n");
}

export const REPL_HELP = [
  "Commands:",
  "  /help              Show this help",
  "  /plan, /build      Read-only planning vs. editing mode",
  "  /diff, /undo       Show / undo file changes Forge made this session",
  "  /compact           Summarize older turns to free up context",
  "  /clear             Start a new conversation",
  "  /sessions          List saved sessions; /resume <n> to continue one",
  "  /yolo              Toggle auto-approval of writes (trusted projects only)",
  "  /trust             Trust this project",
  "  /status            Model, mode, trust, sandbox and token use",
  "  /exit              Quit (Ctrl+D also works)",
  "",
  "Tips: end a line with \\ to continue on the next line; @path attaches a file;\n  !cmd runs a command yourself (the model sees the output next turn);",
  "Ctrl+C interrupts a running turn. Setup checks: forge doctor",
].join("\n");

/** Line input that also works for piped (non-TTY) stdin. */
class Lines {
  private queue: string[] = [];
  private waiting: ((line: string | null) => void) | null = null;
  closed = false;

  constructor(readonly rl: Interface) {
    rl.on("line", (line) => {
      if (this.waiting) {
        const resolve = this.waiting;
        this.waiting = null;
        resolve(line);
      } else {
        this.queue.push(line);
      }
    });

    rl.on("close", () => {
      this.closed = true;
      this.waiting?.(null);
      this.waiting = null;
    });
  }

  next(prompt: string, prefill?: string): Promise<string | null> {
    const queued = this.queue.shift();

    if (queued !== undefined) return Promise.resolve(queued);
    if (this.closed) return Promise.resolve(null);

    this.rl.setPrompt(prompt);
    this.rl.prompt();

    if (prefill) this.rl.write(prefill);

    return new Promise((resolve) => {
      this.waiting = resolve;
    });
  }

  /** Releases a pending read, as if the user entered nothing. */
  cancelRead(): void {
    const resolve = this.waiting;
    this.waiting = null;
    resolve?.(null);
  }
}

const titleOf = (session: SavedSession): string =>
  `${session.id}  ${session.updatedAt.slice(0, 16).replace("T", " ")}  ${session.title}`;

export async function runRepl(): Promise<number> {
  const trust = projectTrust();
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
    terminal: Boolean(process.stdin.isTTY),
  });
  const lines = new Lines(rl);

  // Internal "[Forge] ..." logs would interleave with the chat.
  if (process.env.FORGE_VERBOSE !== "1") {
    const log = console.log;
    console.log = (...args: unknown[]) => {
      if (typeof args[0] === "string" && args[0].includes("[Forge]")) return;
      log(...args);
    };
  }

  let abort: AbortController | null = null;
  let lastCtrlC = 0;
  let streamed = false;

  rl.on("SIGINT", () => {
    if (abort) {
      abort.abort();
      lines.cancelRead();
      return;
    }

    if (Date.now() - lastCtrlC < 1_500) {
      rl.close();
      return;
    }

    lastCtrlC = Date.now();
    console.log(dim("\n(press Ctrl+C again or type /exit to quit)"));
    rl.prompt();
  });

  const ask = async (
    question: string,
    prefill?: string
  ): Promise<string | null> => lines.next(question, prefill);

  toolRegistry.setApprovalHandler(
    async (request: ApprovalRequest): Promise<ApprovalDecision> => {
      console.log(
        `\n${yellow(request.heading ?? `Permission required: ${request.tool}`)}\n`
      );
      console.log(colorDiff(request.preview || "(No preview provided)"));

      const options = request.hint
        ? request.hint
        : request.editable !== undefined
          ? "[y]es  [a]lways  [e]dit  [n]o"
          : "[y]es  [a]lways  [n]o";

      for (;;) {
        const answer = (await ask(`\n${options} › `))?.trim().toLowerCase();

        if (answer === undefined || answer === "" || answer === "n" || answer === "no") {
          return false;
        }

        if (answer === "y" || answer === "yes") return true;
        if (answer === "a" || answer === "always") return "always";

        if ((answer === "e" || answer === "edit") && request.editable !== undefined) {
          const edited = (await ask("edit › ", request.editable))?.trim();

          if (edited) return { edit: edited };
        }
      }
    }
  );

  const onEvent = (event: AgentEvent): void => {
    switch (event.type) {
      case "message.delta":
        streamed = true;
        process.stdout.write(event.text);
        break;
      case "message.end":
        if (streamed) process.stdout.write("\n");
        streamed = false;
        break;
      case "tool.started":
        console.log(dim(`  ⏺ ${event.name}`));
        break;
      case "tool.completed":
        console.log(
          event.status === "success"
            ? dim(`  ✓ ${event.name}`)
            : yellow(`  ✗ ${event.name}: ${event.status}`)
        );
        break;
      case "notice":
        console.log(dim(event.text));
        break;
      case "todos.updated":
        console.log(
          event.todos
            .map(
              (t) =>
                `  ${t.status === "done" ? "☒" : t.status === "in_progress" ? "▶" : "☐"} ${t.text}`
            )
            .join("\n")
        );
        break;
    }
  };

  await startMcp();

  const session = createAgentSession({
    onEvent,
    allowedTools: [...AGENT_TOOLS, ...mcpToolNames()],
  });

  let sessionId = newSessionId();
  let sessionTitle = "";

  const persist = (): void => {
    const turns = session.exportTurns();

    if (turns.length === 0) return;

    try {
      saveSession({
        id: sessionId,
        root: trust.root,
        title: sessionTitle || "(untitled)",
        updatedAt: new Date().toISOString(),
        profile: session.getProfile(),
        mode: session.getMode(),
        plan: session.getPlan(),
        turns,
      });
    } catch {
      // Persistence is best effort.
    }
  };

  const resume = (saved: SavedSession): void => {
    session.loadState(saved.turns, saved.plan);
    session.setMode(saved.mode);
    sessionId = saved.id;
    sessionTitle = saved.title;
    console.log(dim(`Resumed "${saved.title}" (${saved.turns.length} turns)`));
  };

  console.log(
    `${bold("Forge")} ${dim("· readline mode · /help for commands")}\n` +
      dim(`${session.getProfile()} · ${session.getModel()} · ${process.cwd()}`)
  );

  const env = await checkEnvironment(session.getModel());

  if (!env.ok) console.log(yellow("\nSETUP NEEDED\n" + env.lines.join("\n")) + "\n");

  if (!trust.isTrusted()) {
    const answer = await ask(
      `\nTrust this project (${trust.root})?\n` +
        "Trusted: loads AGENTS.md, allows /yolo and remembered 'always' choices.\n" +
        "Untrusted: everything asks first.  [y/N] › "
    );

    if (answer?.trim().toLowerCase().startsWith("y")) trust.trust();
  }

  if (process.argv.includes("--continue")) {
    const latest = listSessions(trust.root, session.getProfile())[0];

    if (latest) resume(latest);
    else console.log(dim("No saved session to continue."));
  }

  let files = new Set<string>();
  void listProjectFiles(process.cwd())
    .then((list) => (files = new Set(list)))
    .catch(() => undefined);

  const shellContexts: string[] = [];

  const runPrompt = async (prompt: string): Promise<void> => {
    abort = new AbortController();
    sessionTitle ||= prompt.replace(/\s+/g, " ").slice(0, 70);

    try {
      const expanded = await expandMentions(prompt, files);

      if (expanded.attachments.length) {
        console.log(
          dim("Attached: " + expanded.attachments.map((a) => a.path).join(", "))
        );
      }

      const notes = shellContexts.splice(0).join("\n\n");

      await session.send(notes ? `${notes}\n\n${expanded.prompt}` : expanded.prompt, abort.signal);
    } catch (error) {
      console.log(
        abort.signal.aborted
          ? dim("Interrupted.")
          : red(`Error: ${error instanceof Error ? error.message : String(error)}`)
      );
    } finally {
      abort = null;
      streamed = false;
      persist();
    }
  };

  // Returns false to quit.
  const command = async (text: string): Promise<boolean> => {
    const [name, ...rest] = text.trim().split(/\s+/);
    const arg = rest.join(" ");

    switch (name) {
      case "/exit":
      case "/quit":
        return false;
      case "/help":
        console.log(REPL_HELP);
        break;
      case "/plan":
      case "/build":
        session.setMode(name === "/plan" ? "plan" : "build");
        console.log(
          name === "/plan"
            ? dim("PLAN mode: read-only. /build to implement.")
            : dim("BUILD mode: edits and commands need approval.")
        );
        break;
      case "/diff":
        console.log(colorDiff(changeLog.diff()));
        break;
      case "/undo":
        console.log(changeLog.undo());
        break;
      case "/clear":
        session.clear();
        sessionId = newSessionId();
        sessionTitle = "";
        console.log(dim("Conversation cleared."));
        break;
      case "/compact": {
        const result = session.compact();
        console.log(
          result
            ? dim(`Compacted ${result.before} → ${result.after} turns.`)
            : dim("Nothing to compact yet.")
        );
        break;
      }
      case "/sessions": {
        const all = listSessions(trust.root, session.getProfile()).slice(0, 10);
        console.log(
          all.length
            ? all.map((s, i) => `${i + 1}. ${titleOf(s)}`).join("\n")
            : "No saved sessions for this project."
        );
        break;
      }
      case "/resume": {
        const all = listSessions(trust.root, session.getProfile());
        const picked = arg ? all[Number(arg) - 1] : all[0];

        if (picked) resume(picked);
        else console.log("No such session. Try /sessions.");
        break;
      }
      case "/yolo":
        if (!trust.isTrusted()) {
          console.log("/yolo needs a trusted project. Run /trust first.");
          break;
        }

        toolRegistry.setYolo(!toolRegistry.isYolo());
        console.log(
          toolRegistry.isYolo()
            ? yellow("YOLO on: writes run without asking (deny rules still apply).")
            : "YOLO off."
        );
        break;
      case "/trust":
        if (trust.isTrusted()) {
          console.log("This project is already trusted.");
        } else {
          trust.trust();
          console.log(`Trusted: ${trust.root}`);
        }
        break;
      case "/status": {
        const usage = session.getUsage();
        console.log(
          `Model:   ${session.getModel(session.getMode())}\n` +
            `Profile: ${session.getProfile()}\n` +
            `Mode:    ${session.getMode()}\n` +
            `Trust:   ${trust.isTrusted() ? "trusted" : "untrusted"}${toolRegistry.isYolo() ? " · YOLO" : ""}\n` +
            `Sandbox: ${sandboxStatus()}\n` +
            `Tokens:  ${usage.promptTokens} in / ${usage.completionTokens} out`
        );
        break;
      }
      default:
        console.log(`Unknown command ${name}. Try /help.`);
    }

    return true;
  };

  for (;;) {
    let text = await lines.next(
      `\n${session.getMode() === "plan" ? cyan("plan") : bold("forge")} ❯ `
    );

    if (text === null) break;

    // A trailing backslash continues the prompt on the next line.
    while (text.endsWith("\\")) {
      const more = await lines.next("… ");

      if (more === null) break;

      text = `${text.slice(0, -1)}\n${more}`;
    }

    text = text.trim();

    if (!text) continue;

    if (text.startsWith("/")) {
      if (!(await command(text))) break;
      continue;
    }

    if (text.startsWith("!")) {
      const run = await runUserShell(text.slice(1));
      console.log(run.ok ? run.output : red(run.output));
      shellContexts.push(shellContext(run));
      continue;
    }

    await runPrompt(text);
  }

  rl.close();
  await stopMcp();
  return 0;
}

const isMain = process.argv[1] === fileURLToPath(import.meta.url);

if (isMain) {
  runRepl()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error) => {
      console.error("[Forge] Fatal error:", error);
      process.exitCode = 1;
    });
}
