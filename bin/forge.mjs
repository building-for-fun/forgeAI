#!/usr/bin/env node
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const tsx = import.meta.resolve("tsx");
const args = process.argv.slice(2);
const hasFFI = process.allowedNodeEnvironmentFlags.has(
  "--experimental-ffi"
);

const HELP = `Forge - local-first AI assistant

Usage:
  forge                 Start the interactive TUI (Node 26+; plain readline UI otherwise)
  forge --profile general  Start a general-purpose assistant (code is default)\n  forge --repl          Force the plain readline UI (or set FORGE_UI=repl)
  forge "your prompt"   One-shot prompt (prints the answer and exits)
  forge -p "prompt" --output-format json [--yes] [--plan] [--allowed-tools a,b]
                        Headless mode for scripts/CI (see: forge -p --help)
  forge setup vision    Build the image model (forge-vision from qwen2.5vl:7b)
  forge setup [base]    Build a tuned Ollama model from a base (default qwen3:4b-instruct -> forge-fast)
  forge skill add <src> Install skills from GitHub/git/local (see: forge skill)
  forge mcp add <name>  Configure an MCP server (see: forge mcp)
  forge provider add    Add a hosted model provider (see: forge provider)
  forge rules [add|rm|check]  Manage allow/ask/deny permission rules
  forge doctor [--json] Check Node, model server, config, sandbox and tools
  forge audit [--denied] [--since 7d] [--all]
                        Show what Forge ran/changed (see: docs/safety.md)
  forge --continue      Resume the latest session for this project
  forge --version       Print the version
  forge --help          Show this help

Config: ~/.forge/.env or a .env in the current directory
  LLM_BASE_URL  (default http://127.0.0.1:11434/v1)
  LLM_MODEL     (default forge-fast)\n  FORGE_PROFILE (code or general; default code)
  LLM_API_KEY   (default ollama)
`;

const MANAGEMENT_COMMANDS = new Set([
  "skill",
  "skills",
  "mcp",
  "provider",
  "providers",
  "audit",
  "doctor",
  "rules",
]);

const INTERACTIVE_FLAGS = new Set([
  "--continue",
  "-c",
  "--repl",
]);

const SIGNAL_EXIT_CODES = {
  SIGINT: 130,
  SIGTERM: 143,
};

/**
 * Execute a Forge entry point using the installed Node.js
 * runtime and the package-local tsx loader.
 *
 * Forge source paths are resolved relative to the installed
 * package, while the child process retains the user's
 * current working directory.
 */
function run(entry, nodeFlags = [], extraArgs = []) {
  const child = spawn(
    process.execPath,
    [
      ...nodeFlags,
      "--import",
      tsx,
      join(root, entry),
      ...extraArgs,
    ],
    {
      stdio: "inherit",
      cwd: process.cwd(),
      env: {
        ...process.env,
        TSX_TSCONFIG_PATH: join(root, "tsconfig.json"),
      },
    }
  );

  const signalHandlers = new Map();

  // Forward termination signals to the child process.
  for (const signal of ["SIGINT", "SIGTERM"]) {
    const handler = () => {
      if (
        child.exitCode === null &&
        child.signalCode === null
      ) {
        child.kill(signal);
      }
    };

    signalHandlers.set(signal, handler);
    process.on(signal, handler);
  }

  // Remove registered signal handlers after completion.
  function cleanup() {
    for (const [signal, handler] of signalHandlers) {
      process.removeListener(signal, handler);
    }

    signalHandlers.clear();
  }

  // Handle failures to start the child process.
  child.once("error", (error) => {
    cleanup();

    console.error(
      `Forge failed to start: ${error.message}`
    );

    process.exitCode = 1;
  });

  // Preserve the child process exit status.
  child.once("exit", (code, signal) => {
    cleanup();

    process.exitCode =
      code ??
      (signal ? SIGNAL_EXIT_CODES[signal] ?? 1 : 1);
  });
}

/**
 * Print the installed package version.
 */
async function printVersion() {
  const { default: pkg } = await import(
    "../package.json",
    {
      with: { type: "json" },
    }
  );

  console.log(pkg.version);
}

/**
 * Launch the interactive Forge interface.
 *
 * Full-screen TUI is used when the installed Node.js
 * runtime supports experimental FFI. Otherwise,
 * Forge falls back to its readline-based interface.
 */
function startInteractive(profile) {
  if (profile !== undefined) process.env.FORGE_PROFILE = profile;
  const shouldResume = args.some(
    (arg) => arg === "--continue" || arg === "-c"
  );

  const resumeArgs = shouldResume
    ? ["--continue"]
    : [];

  if (args.includes("--repl")) {
    process.env.FORGE_UI = "repl";
  }

  if (hasFFI && process.env.FORGE_UI !== "repl") {
    run(
      "src/tui/app.ts",
      ["--experimental-ffi"],
      resumeArgs
    );

    return;
  }

  run("src/cli/repl.ts", [], resumeArgs);
}

/** Recognize profiles for interactive launches without consuming headless
 * option values (such as --append-system-prompt). Headless parses its own flags.
 */
function interactiveProfile(argv) {
  let profile;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (INTERACTIVE_FLAGS.has(arg)) continue;
    if (arg === "--profile") {
      profile = argv[++i];
      if (profile === undefined) return { error: "--profile needs a value" };
    } else if (arg.startsWith("--profile=")) {
      profile = arg.slice("--profile=".length);
    } else {
      return null;
    }
    if (profile !== "code" && profile !== "general") {
      return { error: `Unknown profile "${profile}". Choose code or general.` };
    }
  }
  return { profile };
}

/**
 * Main CLI command dispatcher.
 */
async function main() {
  const command = args[0];

  // Help command.
  if (command === "--help" || command === "-h") {
    console.log(HELP);
    return;
  }

  // Version command.
  if (command === "--version" || command === "-v") {
    await printVersion();
    return;
  }

  // Model setup and configuration.
  if (command === "setup") {
    run("src/modelfile.ts", [], args.slice(1));
    return;
  }

  // Management commands.
  if (MANAGEMENT_COMMANDS.has(command)) {
    run("src/manage.ts", [], args);
    return;
  }

  // Interactive TUI or readline interface.
  const interactive = interactiveProfile(args);
  if (interactive) {
    if (interactive.error) {
      console.error(interactive.error);
      process.exitCode = 2;
      return;
    }
    startInteractive(interactive.profile);
    return;
  }

  // One-shot prompts and headless execution.
  run("src/index.ts", [], args);
}

// Start Forge and gracefully report launcher-level errors.
main().catch((error) => {
  console.error(
    `Forge encountered an unexpected error: ${
      error instanceof Error
        ? error.message
        : String(error)
    }`
  );

  process.exitCode = 1;
});
