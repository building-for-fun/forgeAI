import { execFile, execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { safeEnv } from "../security/paths";

export type GraphAction = "query" | "explain" | "path";

const TIMEOUT_MS = 30_000;
const MAX_OUTPUT_CHARS = 6000;
const DEFAULT_BUDGET = 800;

export const graphFile = (root = process.cwd()): string =>
  join(root, "graphify-out", "graph.json");

let cliPresent: boolean | undefined;

function hasCli(): boolean {
  if (cliPresent === undefined) {
    try {
      execFileSync("graphify", ["--help"], { stdio: "ignore", timeout: 5000 });
      cliPresent = true;
    } catch {
      cliPresent = false;
    }
  }

  return cliPresent;
}

/** A graphify graph exists for this project and the CLI can query it. */
export function graphAvailable(root = process.cwd()): boolean {
  return existsSync(graphFile(root)) && hasCli();
}

export function buildGraphArgs(
  action: GraphAction,
  target: string,
  options: { to?: string; budget?: number } = {}
): string[] {
  const values = [target, ...(options.to ? [options.to] : [])];

  // A value starting with "-" would be parsed as a CLI option.
  if (values.some((v) => !v.trim() || v.trim().startsWith("-"))) {
    throw new Error("Values must be non-empty and must not start with '-'.");
  }

  if (action === "path") {
    if (!options.to) throw new Error("path needs both 'target' and 'to'.");
    return ["path", target, options.to];
  }

  const args = [action, target];

  if (action === "query") {
    args.push("--budget", String(options.budget ?? DEFAULT_BUDGET));
  }

  return args;
}

export function runGraph(
  root: string,
  action: GraphAction,
  target: string,
  options: { to?: string; budget?: number } = {}
): Promise<string> {
  if (!existsSync(graphFile(root))) {
    return Promise.reject(
      new Error("No graph found. Build one with `graphify update .` (no LLM needed for code).")
    );
  }

  const args = buildGraphArgs(action, target, options);

  return new Promise((resolve, reject) => {
    execFile(
      "graphify",
      args,
      { cwd: root, timeout: TIMEOUT_MS, maxBuffer: 4 * 1024 * 1024, encoding: "utf8", env: safeEnv({ NO_COLOR: "1" }) },
      (error, stdout, stderr) => {
        if ((error as NodeJS.ErrnoException | null)?.code === "ENOENT") {
          reject(new Error("graphify is not installed (see https://github.com/Graphify-Labs/graphify)."));
          return;
        }

        const text = (stdout || stderr).trim();

        if (error && !text) {
          reject(new Error(error.message));
          return;
        }

        resolve(
          text.length > MAX_OUTPUT_CHARS
            ? `${text.slice(0, MAX_OUTPUT_CHARS)}\n… (truncated)`
            : text || "No result."
        );
      }
    );
  });
}
