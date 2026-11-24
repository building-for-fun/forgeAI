#!/usr/bin/env node
import { spawn, spawnSync } from "node:child_process";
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
  forge                 Start the interactive TUI (Node 26+)
  forge "your prompt"   One-shot prompt
  forge --cli           Classic line-based REPL
  forge setup           Build the local Ollama model (forge-fast)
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

function setup() {
  const result = spawnSync(
    "ollama",
    [
      "create",
      "forge-fast",
      "-f",
      join(root, "ollama", "Modelfile.fast"),
    ],
    { stdio: "inherit" }
  );

  if (result.error) {
    console.error(
      "Could not run `ollama`. Install it from https://ollama.com " +
        "and make sure it is on your PATH."
    );
    process.exit(1);
  }

  process.exit(result.status ?? 1);
}

if (args[0] === "--help" || args[0] === "-h") {
  console.log(HELP);
} else if (args[0] === "--version" || args[0] === "-v") {
  const { default: pkg } = await import("../package.json", {
    with: { type: "json" },
  });
  console.log(pkg.version);
} else if (args[0] === "setup") {
  setup();
} else if (
  args.length === 0 ||
  args[0] === "--continue" ||
  args[0] === "-c"
) {
  const resume = args.length > 0 ? ["--continue"] : [];
  if (hasFFI) {
    run("src/tui/app.ts", ["--experimental-ffi"], resume);
  } else {
    console.error(
      `The TUI needs Node 26+ (found ${process.version}); ` +
        "starting the classic REPL instead.\n"
    );
    run("src/index.ts");
  }
} else {
  run("src/index.ts", [], args[0] === "--cli" ? [] : args);
}
