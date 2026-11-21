
import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

async function git(args: string[]): Promise<string> {
  const { stdout } = await execFileAsync(
    "git",
    ["--no-optional-locks", ...args],
    {
      cwd: process.cwd(),
      timeout: 10_000,
      maxBuffer: 128 * 1024,
      encoding: "utf8",
    }
  );

  return stdout.trim();
}

export async function gitStatusTool(): Promise<string> {
  const root = await git([
    "rev-parse",
    "--show-toplevel",
  ]);

  const branch = await git([
    "branch",
    "--show-current",
  ]);

  const commit = await git([
    "rev-parse",
    "--short",
    "HEAD",
  ]).catch(() => "No commits yet");

  const status = await git([
    "-c",
    "core.fsmonitor=false",
    "status",
    "--porcelain=v1",
    "--untracked-files=normal",
  ]);

  return JSON.stringify({
    root,
    branch: branch || "(detached HEAD)",
    commit,
    clean: status.length === 0,
    changes: status || "Working tree clean",
  });
}
