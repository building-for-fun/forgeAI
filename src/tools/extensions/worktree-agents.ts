import { execFile, spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

import { safeEnv } from "../../security/paths";
import { mapLimit } from "./subagent";

const git = promisify(execFile);

const AGENT_TIMEOUT_MS = 600_000;
const IDENTITY = ["-c", "user.name=Forge", "-c", "user.email=forge@localhost"];

export type WriterOutcome = {
  task: string;
  branch: string;
  answer: string;
  /** merged = changes landed; unchanged = no edits; conflict/failed keep the branch. */
  status: "merged" | "unchanged" | "conflict" | "failed";
  detail?: string;
};

/** Runs one agent inside `dir` (its own worktree) and returns its answer. */
export type WriterRunner = (dir: string, task: string) => Promise<string>;

async function run(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await git("git", args, { cwd, maxBuffer: 8 * 1024 * 1024 });

  return stdout.trim();
}

/** Default runner: a headless Forge child process, so each agent has its own cwd. */
export const forgeChildRunner: WriterRunner = (dir, task) =>
  new Promise((resolve, reject) => {
    const bin = join(import.meta.dirname, "../../../bin/forge.mjs");
    const child = spawn(
      process.execPath,
      [bin, "-p", task, "--output-format", "json", "--yes"],
      {
        cwd: dir,
        env: { ...safeEnv({}), FORGE_WRITER_CHILD: "1" },
        stdio: ["ignore", "pipe", "pipe"],
        timeout: AGENT_TIMEOUT_MS,
      }
    );
    let out = "";

    child.stdout.on("data", (chunk) => (out += chunk));
    child.on("error", reject);
    child.on("close", () => {
      try {
        const line = out.trim().split("\n").pop() ?? "";
        const parsed = JSON.parse(line) as { result?: string; is_error?: boolean };

        if (parsed.is_error) {
          reject(new Error(String(parsed.result)));
        } else {
          resolve(String(parsed.result ?? ""));
        }
      } catch {
        reject(new Error("Agent produced no result"));
      }
    });
  });

/**
 * Runs each task in its own git worktree on its own branch, then merges the
 * branches that changed files back into the current branch one at a time.
 * A branch that conflicts is left in place for the user to resolve.
 */
export async function runInWorktrees(
  repo: string,
  tasks: string[],
  limit: number,
  runner: WriterRunner = forgeChildRunner
): Promise<WriterOutcome[]> {
  if ((await run(repo, ["status", "--porcelain"])) !== "") {
    throw new Error(
      "Working tree has uncommitted changes. Commit or stash them first so " +
        "agent branches (which start from HEAD) merge cleanly."
    );
  }

  const id = Date.now().toString(36);
  const root = await mkdtemp(join(tmpdir(), "forge-worktrees-"));

  try {
    // Worktree creation mutates shared repository metadata. Serialize setup
    // to avoid Git lock contention, then run the independent agents in parallel.
    const base = await run(repo, ["rev-parse", "HEAD"]);
    const prepared: { dir: string; outcome: WriterOutcome; ready: boolean }[] = [];
    for (const [i, task] of tasks.entries()) {
      const branch = `forge/${id}-${i + 1}`;
      const dir = join(root, String(i + 1));
      const outcome: WriterOutcome = { task, branch, answer: "", status: "failed" };
      let ready = false;
      try {
        await run(repo, ["worktree", "add", "-q", "-b", branch, dir, base]);
        ready = true;
      } catch (error) {
        outcome.detail = error instanceof Error ? error.message : String(error);
      }
      prepared.push({ dir, outcome, ready });
    }
    const outcomes = await mapLimit(prepared, limit, async ({ dir, outcome, ready }) => {
      if (!ready) return outcome;
      const task = outcome.task;
      try {
        outcome.answer = await runner(dir, task);

        if ((await run(dir, ["status", "--porcelain"])) === "") {
          outcome.status = "unchanged";
          return outcome;
        }

        await run(dir, ["add", "-A"]);
        await run(dir, [
          ...IDENTITY,
          "commit",
          "-q",
          "-m",
          `forge agent: ${task.slice(0, 60)}`,
        ]);
        outcome.status = "conflict"; // until merged below
      } catch (error) {
        outcome.detail = error instanceof Error ? error.message : String(error);
      }

      return outcome;
    });

    for (const outcome of outcomes) {
      if (outcome.status !== "conflict") {
        continue;
      }

      try {
        await run(repo, [
          ...IDENTITY,
          "merge",
          "--no-ff",
          "-q",
          "-m",
          `Merge ${outcome.branch}`,
          outcome.branch,
        ]);
        outcome.status = "merged";
      } catch {
        await run(repo, ["merge", "--abort"]).catch(() => undefined);
        outcome.detail = `Merge conflict; resolve with: git merge ${outcome.branch}`;
      }
    }

    return outcomes;
  } finally {
    await rm(root, { recursive: true, force: true });
    await run(repo, ["worktree", "prune"]).catch(() => undefined);
  }
}

/** Delete branches that merged or changed nothing; keep the rest for review. */
export async function cleanupBranches(
  repo: string,
  outcomes: WriterOutcome[]
): Promise<void> {
  for (const o of outcomes) {
    if (o.status === "merged" || o.status === "unchanged") {
      await run(repo, ["branch", "-D", o.branch]).catch(() => undefined);
    }
  }
}
