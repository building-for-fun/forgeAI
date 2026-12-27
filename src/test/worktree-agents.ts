import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { cleanupBranches, runInWorktrees } from "../tools/extensions/worktree-agents";

const sh = (cwd: string, ...args: string[]) =>
  execFileSync("git", args, { cwd, encoding: "utf8" }).trim();

const repo = mkdtempSync(join(tmpdir(), "forge-wt-test-"));
sh(repo, "init", "-q", "-b", "main");
sh(repo, "config", "user.email", "t@t");
sh(repo, "config", "user.name", "t");
writeFileSync(join(repo, "shared.txt"), "base\n");
sh(repo, "add", "-A");
sh(repo, "commit", "-q", "-m", "init");

// Fake agents edit files in their own worktree.
const runner = async (dir: string, task: string) => {
  if (task === "a") writeFileSync(join(dir, "a.txt"), "A\n");
  if (task === "b") writeFileSync(join(dir, "b.txt"), "B\n");
  if (task === "c1") writeFileSync(join(dir, "shared.txt"), "one\n");
  if (task === "c2") writeFileSync(join(dir, "shared.txt"), "two\n");
  if (task === "boom") throw new Error("agent crashed");
  return `did ${task}`;
};

const out = await runInWorktrees(repo, ["a", "b", "noop", "boom"], 2, runner);
assert.deepEqual(out.map((o) => o.status), ["merged", "merged", "unchanged", "failed"], JSON.stringify(out));
assert.equal(readFileSync(join(repo, "a.txt"), "utf8"), "A\n");
assert.equal(readFileSync(join(repo, "b.txt"), "utf8"), "B\n");
assert.match(out[3].detail ?? "", /agent crashed/);

// Conflicting edits: first lands, second keeps its branch and leaves the tree clean.
const clash = await runInWorktrees(repo, ["c1", "c2"], 2, runner);
assert.deepEqual(clash.map((o) => o.status), ["merged", "conflict"], JSON.stringify(clash));
assert.equal(sh(repo, "status", "--porcelain"), "");
await cleanupBranches(repo, [...out, ...clash]);
const branches = sh(repo, "branch", "--list", "forge/*");
assert.ok(branches.includes(clash[1].branch));
assert.ok(!branches.includes(clash[0].branch));
assert.ok(!branches.includes(out[0].branch));

// Dirty tree is refused before anything runs.
writeFileSync(join(repo, "dirty.txt"), "x");
await assert.rejects(runInWorktrees(repo, ["a"], 1, runner), /uncommitted/);

// Nested use is refused.
process.env.FORGE_WRITER_CHILD = "1";
const { runWriters } = await import("../tools/extensions/run-writers.tool");
const nested = await runWriters.run({ tasks: ["a"] });
assert.equal(nested.status, "error");

console.log("worktree-agents ok");
