import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { promisify } from "node:util";

const run = promisify(execFile);

export type GitInfo = { branch: string; changed: number };

/** Current branch and number of changed files; null outside a git repo. */
export async function gitInfo(cwd: string): Promise<GitInfo | null> {
  try {
    const { stdout } = await run(
      "git",
      ["--no-optional-locks", "status", "--porcelain=v1", "--branch"],
      { cwd, timeout: 3_000, maxBuffer: 1024 * 1024, encoding: "utf8" }
    );

    return parseGitStatus(stdout);
  } catch {
    return null;
  }
}

export function parseGitStatus(output: string): GitInfo | null {
  const lines = output.split("\n").filter(Boolean);
  const head = lines[0]?.startsWith("## ") ? lines[0].slice(3) : "";

  if (!head) return null;

  const branch = head.startsWith("No commits yet on ")
    ? head.slice("No commits yet on ".length)
    : head.startsWith("HEAD (no branch)")
      ? "detached"
      : head.split("...")[0].split(" ")[0];

  return { branch, changed: lines.length - 1 };
}

export function shortPath(path: string, home = homedir()): string {
  return home && (path === home || path.startsWith(`${home}/`))
    ? `~${path.slice(home.length)}`
    : path;
}

export function formatLocation(cwd: string, git: GitInfo | null): string {
  const where = shortPath(cwd);

  if (!git) return where;

  return `${where}  ⎇ ${git.branch}${git.changed ? ` ±${git.changed}` : ""}`;
}

export type SafetyState = {
  trusted: boolean;
  yolo: boolean;
  sandbox: boolean;
};

/** Safety badges: the ones that matter for an unsupervised agent. */
export function formatSafety(state: SafetyState): string {
  return [
    state.yolo ? "YOLO" : state.trusted ? "trusted" : "untrusted",
    state.sandbox ? "sandboxed" : "unsandboxed",
  ].join(" · ");
}
