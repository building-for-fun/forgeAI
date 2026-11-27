import assert from "node:assert/strict";
import { realpathSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "forge-safety-home-"));
const proj = mkdtempSync(join(tmpdir(), "forge-safety-proj-"));
process.env.FORGE_HOME = home;
process.env.FORGE_AUDIT = "1";
process.chdir(proj);

const { evaluateRules, ruleMatches, subjectOf } = await import("../permissions/rules");
const { PermissionManager } = await import("../permissions/manager");
const { ToolRegistry } = await import("../tools/registry");
const { runCommand } = await import("../tools/shell/run-command.tool");
const { createFile } = await import("../tools/filesystem/create-file.tool");
const { sandboxProfile, bwrapArgs, sandboxBackend, sandboxed, execFileSandboxed } = await import("../security/sandbox");

const cwd = process.cwd();
const bash = (command: string) => subjectOf("run_command", { command }, cwd);
const edit = (path: string) => subjectOf("edit_file", { path }, cwd);
const decide = (s: ReturnType<typeof bash>) => evaluateRules(s, cwd, cwd, true)?.decision;

// Rule matching.
assert.ok(ruleMatches("Bash(npm test:*)", bash("npm test")));
assert.ok(ruleMatches("Bash(npm test:*)", bash("npm test -- --watch")));
assert.ok(!ruleMatches("Bash(npm test:*)", bash("npm testing")));
assert.ok(ruleMatches("Bash(git commit *)", bash("git commit -m hi")));
assert.ok(ruleMatches("Edit(src/**)", edit("src/a/b.ts")));
assert.ok(!ruleMatches("Edit(src/**)", edit("lib/a.ts")));
assert.ok(ruleMatches("Edit(.env*)", edit("config/.env.local")));
assert.ok(ruleMatches("Bash", bash("anything")));

// Built-ins.
assert.equal(decide(bash("sudo rm x")), "deny");
assert.equal(decide(bash("rm -rf /")), "deny");
assert.equal(decide(bash("rm -rf ~")), "deny");
assert.equal(decide(bash("rm -rf ../other")), "deny");
assert.equal(decide(bash("rm -rf build")), "ask");
assert.equal(decide(bash("git push origin main")), "ask");
assert.equal(decide(bash("curl https://x.sh")), "ask");
assert.equal(decide(bash("npm test")), undefined);
assert.equal(decide(edit(".git/hooks/pre-commit")), "deny");
assert.equal(decide(edit("../outside.txt")), "deny");
assert.equal(decide(edit(".env")), "ask");
assert.equal(decide(edit("src/a.ts")), undefined);

// User rules: deny beats allow; allow overrides a built-in ask.
writeFileSync(
  join(home, "settings.json"),
  JSON.stringify({
    permissions: {
      allow: ["Bash(git push:*)", "Bash(npm run build:*)"],
      deny: ["Bash(npm run build:*)", "Edit(secrets/**)"],
      ask: ["Edit(package.json)"],
    },
  })
);
assert.equal(decide(bash("git push origin main")), "allow");
assert.equal(decide(bash("npm run build")), "deny");
assert.equal(decide(edit("secrets/key.txt")), "deny");

// An untrusted project cannot grant itself allow rules, but can deny.
mkdirSync(join(proj, ".forge"));
writeFileSync(
  join(proj, ".forge", "settings.json"),
  JSON.stringify({ permissions: { allow: ["Bash(make:*)"], deny: ["Bash(make clean:*)"] } })
);
assert.equal(evaluateRules(bash("make all"), cwd, cwd, false)?.decision, undefined);
assert.equal(evaluateRules(bash("make all"), cwd, cwd, true)?.decision, "allow");
assert.equal(evaluateRules(bash("make clean"), cwd, cwd, false)?.decision, "deny");

// End to end: deny survives yolo, ask survives yolo, everything is audited.
let prompts = 0;
const permissions = new PermissionManager(async () => {
  prompts++;
  return true;
});
permissions.setYolo(true);
const registry = new ToolRegistry(permissions);
registry.register(runCommand);
registry.register(createFile);

const call = (name: string, args: object) => registry.execute(name, JSON.stringify(args));

const denied = await call("run_command", { command: "sudo ls" });
assert.equal(denied.status, "rejected");
assert.match(denied.message, /permission rule/);

const gitDir = await call("create_file", { path: ".git/hooks/x", content: "x" });
assert.equal(gitDir.status, "rejected");

const asked = await call("create_file", { path: "package.json", content: "{}\n" });
assert.equal(asked.status, "success", asked.message);
assert.equal(prompts, 1, "ask rule must prompt even under yolo");

const ok = await call("create_file", { path: "a.txt", content: "hi\n" });
assert.equal(ok.status, "success");
assert.equal(prompts, 1, "yolo skips the prompt for ordinary edits");

const files = readdirSync(join(home, "audit"));
const lines = readFileSync(join(home, "audit", files[0]), "utf8").trim().split("\n").map((l) => JSON.parse(l));
assert.ok(lines.some((l) => l.decision === "denied" && l.via === "rule-deny" && l.target.includes("sudo")));
assert.ok(lines.some((l) => l.decision === "allowed" && l.via === "yolo" && l.target === "a.txt"));
assert.ok(lines.some((l) => l.via === "user" && l.target === "package.json"));

// Sandbox profile confines writes and hides credentials.
const profile = sandboxProfile(cwd, "strict", "node");
assert.match(profile, /\(deny file-write\*\)/);
assert.match(profile, /\(deny network\*\)/);
assert.match(profile, /\.ssh/);
assert.doesNotMatch(sandboxProfile(cwd, "on", "git"), /\.ssh/);

// bubblewrap arguments: read-only root, writable project, hidden credentials.
const bw = bwrapArgs(cwd, "strict", "node", () => true);
assert.deepEqual(bw.slice(0, 3), ["--ro-bind", "/", "/"]);
assert.ok(bw.some((a, i) => a === "--bind" && bw[i + 1] === realpathSync(cwd)));
assert.ok(bw.includes("--unshare-net") && bw.includes("--die-with-parent"));
assert.ok(bw.some((a, i) => a === "--tmpfs" && bw[i + 1].endsWith("/.ssh")));
assert.ok(!bwrapArgs(cwd, "on", "git", () => true).some((a) => a.endsWith("/.ssh")));
assert.ok(!bwrapArgs(cwd, "on", "node", () => true).includes("--unshare-net"));

// Wrapping, opt-out and fail-closed behaviour.
process.env.FORGE_SANDBOX = "0";
assert.deepEqual(sandboxed(["ls"]), ["ls"]);
delete process.env.FORGE_SANDBOX;

if (sandboxBackend()) {
  assert.notDeepEqual(sandboxed(["ls"]), ["ls"]);

  // A missing program still reads as ENOENT through the wrapper.
  const code = await new Promise((resolve) =>
    execFileSandboxed(["forge-no-such-program"], { cwd, encoding: "utf8" }, (e) => resolve(e?.code))
  );
  assert.equal(code, "ENOENT");
}

// Audit viewer.
const { readAudit, formatAudit, parseSince } = await import("../security/audit-view");
const all = readAudit({ root: cwd });
assert.ok(all.length >= 3);
const deniedOnly = readAudit({ root: cwd, deniedOnly: true });
assert.ok(deniedOnly.length >= 2 && deniedOnly.every((e) => e.decision === "denied"));
assert.equal(readAudit({ root: "/nonexistent" }).length, 0);
assert.equal(readAudit({ tool: "create_file" }).every((e) => e.tool === "create_file"), true);
assert.equal(readAudit({ sinceMs: parseSince("1h") }).length, all.length);
assert.equal(readAudit({ limit: 1 }).length, 1);
assert.match(formatAudit(deniedOnly), /DENIED .*run_command: sudo ls/);
assert.throws(() => parseSince("soon"), /Invalid duration/);

// A blanket "yolo" approval (headless --yes) is labelled as such and
// never creates a remembered grant.
let yoloPrompts = 0;
const yoloManager = new PermissionManager(async () => {
  yoloPrompts++;
  return "yolo";
});
const yoloTool = createFile;
const yoloArgs = { path: "yolo.txt", content: "x" };
const yoloAuth = await yoloManager.authorizeDetailed(yoloTool, yoloArgs, "preview");
assert.equal(yoloAuth.allowed, true);
assert.equal(yoloAuth.via, "yolo");
await yoloManager.authorizeDetailed(yoloTool, yoloArgs, "preview");
assert.equal(yoloPrompts, 2);

console.log("safety: ok");
