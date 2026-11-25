import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { gitBranch, gitCommit, gitPush } from "../tools/git/write.tool";
import { ghPrCreate } from "../tools/git/gh.tool";
import { validatePaths } from "../tools/git/run";

const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8" }).trim();

const dir = realpathSync(mkdtempSync(join(tmpdir(), "forge-gitwrite-")));
process.chdir(dir);
git("init", "-q", "-b", "main");
git("config", "user.email", "t@example.com");
git("config", "user.name", "Test");
git("config", "commit.gpgsign", "false");

async function prepare(tool: any, args: unknown) {
  return tool.prepare(args);
}

for (const bad of [".env", "a/.env.local", "id_rsa", "k.pem", "-x", "/etc/passwd", "../x"]) {
  assert.throws(() => validatePaths([bad]), /./, bad);
}
validatePaths(["src/a.ts", "README.md"]);

await assert.rejects(prepare(gitCommit, { message: "init" }), /Nothing is staged/);

writeFileSync("a.txt", "hello\n");
writeFileSync(".env", "SECRET=1\n");
await assert.rejects(prepare(gitCommit, { message: "add env", files: [".env"] }), /secrets/);
await assert.rejects(prepare(gitCommit, { message: "add all", files: ["."] }), /secrets/);
await assert.rejects(prepare(gitCommit, { message: "add all", files: ["*"] }), /Nothing to commit|secrets/);
await assert.rejects(prepare(gitCommit, { message: "magic", files: [":(top)"] }), /Invalid path/);

const prepared = await prepare(gitCommit, { message: "add a", files: ["a.txt"] });
assert.match(prepared.preview, /a\.txt/);
assert.equal(git("status", "--short", "a.txt"), "?? a.txt");

const committed = await prepared.apply();
assert.equal(committed.status, "success", committed.message);
assert.equal(git("log", "--format=%s"), "add a");
assert.equal(git("status", "--short"), "?? .env");

await assert.rejects(prepare(gitPush, {}), /default branch/);
await assert.rejects(prepare(ghPrCreate, { title: "title", body: "" }), /default branch/);

await assert.rejects(prepare(gitBranch, { action: "create", name: "bad name" }));
await assert.rejects(prepare(gitBranch, { action: "create", name: "-x" }));

const branch = await prepare(gitBranch, { action: "create", name: "feature/x" });
assert.equal((await branch.apply()).status, "success");
assert.equal(git("branch", "--show-current"), "feature/x");

const push = await prepare(gitPush, {});
assert.match(push.preview, /feature\/x/);

console.log("git-write tests passed");
