import { execFile } from "node:child_process";
import { safeEnv } from "../../security/paths";
import { sandboxed } from "../../security/sandbox";

const SAFE_TIMEOUT_MS = 60_000;
const APPROVED_TIMEOUT_MS = 180_000;
const MAX_OUTPUT_CHARS = 6_000;

// Commands that only inspect or verify the project run without approval.
const SAFE_NPM_SCRIPTS = new Set([
  "typecheck",
  "lint",
  "test",
  "build",
]);

const SAFE_GIT_SUBCOMMANDS = new Set([
  "status",
  "diff",
  "log",
  "show",
  "blame",
  "ls-files",
  "rev-parse",
  "rev-list",
  "describe",
  "shortlog",
]);

// `git branch` only lists with these flags; anything else can create or delete.
const SAFE_GIT_BRANCH_FLAGS = new Set([
  "-a",
  "-r",
  "-v",
  "-vv",
  "--list",
  "--show-current",
]);

const VERSION_PROGRAMS = new Set(["node", "npm", "git", "npx", "tsc"]);

/**
 * Split a command line into argv without invoking a shell.
 * Shell operators are rejected so they are never silently
 * passed as literal arguments.
 */
export function parseCommand(command: string): string[] {
  const argv: string[] = [];
  let current = "";
  let quote: '"' | "'" | null = null;
  let started = false;

  for (const char of command.trim()) {
    if (quote) {
      if (char === quote) {
        quote = null;
      } else {
        current += char;
      }

      continue;
    }

    if (char === '"' || char === "'") {
      quote = char;
      started = true;
    } else if (/\s/.test(char)) {
      if (char === "\n" || char === "\r") {
        throw new Error("Multi-line commands are not supported");
      }

      if (started) {
        argv.push(current);
        current = "";
        started = false;
      }
    } else if (";|&<>`".includes(char)) {
      throw new Error(
        "Shell operators (; | & < > `) are not supported. " +
          "Run one simple command at a time."
      );
    } else {
      current += char;
      started = true;
    }
  }

  if (quote) {
    throw new Error("Unterminated quote in command");
  }

  if (started) {
    argv.push(current);
  }

  if (argv.length === 0) {
    throw new Error("Empty command");
  }

  return argv;
}

export function isSafeCommand(argv: readonly string[]): boolean {
  const [program, first, second, ...rest] = argv;

  if (program === "npm") {
    if (first === "test" && argv.length === 2) {
      return true;
    }

    return (
      first === "run" &&
      SAFE_NPM_SCRIPTS.has(second ?? "") &&
      rest.length === 0
    );
  }

  if (program === "git") {
    if (first === "branch") {
      return argv.slice(2).every((arg) => SAFE_GIT_BRANCH_FLAGS.has(arg));
    }

    return (
      SAFE_GIT_SUBCOMMANDS.has(first ?? "") &&
      !argv.some(
        (arg) =>
          arg === "--output" ||
          arg.startsWith("--output=") ||
          arg === "--ext-diff" ||
          arg === "--textconv" ||
          arg === "-O" ||
          arg.startsWith("--open-files-in-pager")
      )
    );
  }

  if (VERSION_PROGRAMS.has(program ?? "")) {
    return argv.length === 2 && (first === "--version" || first === "-v");
  }

  return false;
}

function tail(text: string): string {
  return text.length <= MAX_OUTPUT_CHARS
    ? text
    : "[output truncated]\n" + text.slice(-MAX_OUTPUT_CHARS);
}

export async function runCommandTool(
  argv: readonly string[],
  safe: boolean
): Promise<{ ok: boolean; message: string }> {
  const [program, ...args] = sandboxed(argv);

  return new Promise((resolve) => {
    execFile(
      program,
      args,
      {
        cwd: process.cwd(),
        timeout: safe ? SAFE_TIMEOUT_MS : APPROVED_TIMEOUT_MS,
        maxBuffer: 1024 * 1024,
        encoding: "utf8",
        env: safeEnv({ CI: "1", NO_COLOR: "1" }),
      },
      (error, stdout, stderr) => {
        const output = tail(
          [stdout, stderr].filter(Boolean).join("\n").trim()
        );

        if (!error) {
          resolve({
            ok: true,
            message: output || "(no output) exit code 0",
          });
          return;
        }

        const code =
          typeof error.code === "number"
            ? `exit code ${error.code}`
            : error.killed
              ? "timed out"
              : error.message;

        resolve({
          ok: false,
          message: `Command failed (${code})\n${output}`.trim(),
        });
      }
    );
  });
}
