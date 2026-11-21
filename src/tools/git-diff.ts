
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

type DiffMode = "staged" | "unstaged";

const MAX_OUTPUT = 16_000;

export async function gitDiffTool(
  mode: DiffMode = "unstaged"
): Promise<string> {
  if (mode !== "staged" && mode !== "unstaged") {
    throw new Error("Invalid Git diff mode");
  }

  const args = [
    "--no-optional-locks",
    "diff",
    "--no-ext-diff",
    "--no-textconv",
    "--no-color",
    ...(mode === "staged" ? ["--cached"] : []),
  ];

  const { stdout } = await execFileAsync("git", args, {
    cwd: process.cwd(),
    timeout: 10_000,
    maxBuffer: 1024 * 1024,
    encoding: "utf8",
  });

  return JSON.stringify({
    mode,
    empty: stdout.length === 0,
    truncated: stdout.length > MAX_OUTPUT,
    diff: stdout.slice(0, MAX_OUTPUT),
  });
}
