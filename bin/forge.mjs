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

const HELP = `Forge - local agentic coding assistant

Usage:
  forge                 Start the interactive TUI (Node 26+; plain readline UI otherwise)
  forge --repl          Force the plain readline UI (or set FORGE_UI=repl)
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
  LLM_MODEL     (default forge-fast)
  LLM_API_KEY   (default ollama)
`;

function run(entry, nodeFlags = [], extraArgs = []) {
  const child = spawn(
    process.execPath,
    [...nodeFlags, "--import", tsx, join(root, entry), ...extraArgs],
    {
      stdio: "inherit",
      cwd: process.cwd(),
      env: {
        ...process.env,
        TSX_TSCONFIG_PATH: join(root, "tsconfig.json"),
      },
    }
  );

  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => child.kill(signal));
  }

  child.on("exit", (code, signal) => {
    process.exitCode = code ?? (signal ? 1 : 0);
  });
}

if (args[0] === "--help" || args[0] === "-h") {
  console.log(HELP);
} else if (args[0] === "--version" || args[0] === "-v") {
  const { default: pkg } = await import("../package.json", {
    with: { type: "json" },
  });
  console.log(pkg.version);
} else if (args[0] === "setup") {
  run("src/modelfile.ts", [], args.slice(1));
} else if (["skill", "skills", "mcp", "provider", "providers", "audit", "doctor", "rules"].includes(args[0])) {
  run("src/manage.ts", [], args);
} else if (
  args.every((a) => ["--continue", "-c", "--repl"].includes(a))
) {
  const resume = args.some((a) => a === "--continue" || a === "-c") ? ["--continue"] : [];
  if (args.includes("--repl")) process.env.FORGE_UI = "repl";
  if (hasFFI && process.env.FORGE_UI !== "repl") {
    run("src/tui/app.ts", ["--experimental-ffi"], resume);
  } else {
    run("src/cli/repl.ts", [], resume);
  }
} else {
  run("src/index.ts", [], args);
}
