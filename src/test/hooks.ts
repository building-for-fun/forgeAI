import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "forge-hooks-"));
process.env.FORGE_HOME = home;

const { ToolRegistry } = await import("../tools/registry");
const { PermissionManager } = await import("../permissions/manager");
const { success } = await import("../tools/types");
const { z } = await import("zod");
const { defineTool } = await import("../tools/types");
const { runHooks } = await import("../hooks");
const { expandCommand, loadCommands } = await import("../extensions/registry");

writeFileSync(
  join(home, "hooks.json"),
  JSON.stringify({
    hooks: {
      PreToolUse: [
        { matcher: "danger_.*", command: "echo 'no dangerous tools' >&2; exit 2" },
        { command: "cat > /dev/null; exit 0" },
        { matcher: "never", command: "exit 2" },
      ],
      PostToolUse: [{ matcher: "echo_tool", command: "echo formatted" }],
      UserPromptSubmit: [
        { command: "grep -q forbidden && { echo 'prompt refused' >&2; exit 2; } || echo extra-context" },
      ],
    },
  })
);

const make = (name: string) =>
  defineTool({
    name,
    description: name,
    access: "read",
    schema: z.strictObject({}),
    async execute() {
      return success("ran");
    },
  });

const registry = new ToolRegistry(new PermissionManager());
registry.register(make("danger_tool"));
registry.register(make("echo_tool"));

const blocked = await registry.execute("danger_tool", "{}");
assert.equal(blocked.status, "rejected");
assert.match(blocked.message, /no dangerous tools/);

const ok = await registry.execute("echo_tool", "{}");
assert.equal(ok.status, "success");
assert.match(ok.message, /ran\n\[hook\] formatted/);

// Hooks receive the payload on stdin as JSON.
writeFileSync(
  join(home, "hooks.json"),
  JSON.stringify({ hooks: { UserPromptSubmit: [{ command: "grep -q forbidden && { echo refused >&2; exit 2; }; echo ctx" }] } })
);
assert.equal((await runHooks("UserPromptSubmit", { prompt: "forbidden thing" })).blocked, "refused");
assert.equal((await runHooks("UserPromptSubmit", { prompt: "fine" })).output, "ctx");

// A failing (non-2) or timing-out hook never blocks.
writeFileSync(join(home, "hooks.json"), JSON.stringify({ hooks: { PreToolUse: [{ command: "exit 1" }] } }));
assert.equal((await runHooks("PreToolUse", { tool: "x" })).blocked, undefined);

// Hooks run in the OS sandbox: they cannot write outside the project.
const { sandboxBackend, sandboxMode } = await import("../security/sandbox");
const { homedir } = await import("node:os");
const { existsSync, rmSync } = await import("node:fs");

if (sandboxBackend() && sandboxMode() !== "off") {
  const escape = join(homedir(), `.forge-hook-escape-${process.pid}`);
  const hook = (extra: object) =>
    JSON.stringify({ hooks: { PreToolUse: [{ command: `touch ${escape}`, ...extra }] } });

  writeFileSync(join(home, "hooks.json"), hook({}));
  await runHooks("PreToolUse", { tool: "x" });
  assert.equal(existsSync(escape), false, "sandboxed hook wrote outside the project");

  writeFileSync(join(home, "hooks.json"), hook({ sandbox: false }));
  await runHooks("PreToolUse", { tool: "x" });
  assert.equal(existsSync(escape), true, "sandbox:false hook should run unconfined");
  rmSync(escape, { force: true });
}

// Hooks never see credential-like environment variables.
process.env.MY_SECRET_TOKEN = "s3cret";
writeFileSync(join(home, "hooks.json"), JSON.stringify({ hooks: { UserPromptSubmit: [{ command: "echo \"[$MY_SECRET_TOKEN]\"" }] } }));
assert.equal((await runHooks("UserPromptSubmit", { prompt: "x" })).output, "[]");

// Custom slash commands.
mkdirSync(join(home, "commands"));
writeFileSync(join(home, "commands", "review.md"), "---\ndescription: Review code\n---\nReview $1 focusing on $2.");
writeFileSync(join(home, "commands", "explain.md"), "Explain the code.");
const commands = loadCommands(process.cwd(), false);
assert.deepEqual(commands.map((c) => c.name).sort(), ["explain", "review"]);
assert.equal(commands.find((c) => c.name === "review")?.description, "Review code");
assert.equal(expandCommand("/review a.ts bugs", commands), "Review a.ts focusing on bugs.");
assert.equal(expandCommand("/explain src/x.ts", commands), "Explain the code.\n\nsrc/x.ts");
assert.equal(expandCommand("/nope", commands), null);
assert.equal(expandCommand("plain text", commands), null);

console.log("hooks: ok");
