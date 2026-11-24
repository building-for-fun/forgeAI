import assert from "node:assert/strict";

import { PermissionManager } from "../permissions/manager";
import { AgentSession } from "../session/agent-session";
import { buildInitPrompt } from "../init";
import { loadInstructions } from "../instructions";
import { selectContext } from "../session/context";
import { readFileTool } from "../tools/filesystem/read-file";
import { ToolRegistry } from "../tools/registry";
import { runCommand } from "../tools/shell/run-command.tool";
import {
  isSafeCommand,
  parseCommand,
} from "../tools/shell/run-command";

assert.deepEqual(parseCommand('git log --grep "a b"'), [
  "git",
  "log",
  "--grep",
  "a b",
]);
assert.throws(() => parseCommand("ls | wc"), /Shell operators/);
assert.throws(() => parseCommand("echo 'x"), /Unterminated/);

assert.ok(isSafeCommand(parseCommand("npm run typecheck")));
assert.ok(isSafeCommand(parseCommand("git status")));
assert.ok(!isSafeCommand(parseCommand("npm run typecheck -- --x")));
assert.ok(!isSafeCommand(parseCommand("git diff --output=x")));
assert.ok(!isSafeCommand(parseCommand("git push")));
assert.ok(!isSafeCommand(parseCommand("rm -rf dist")));

let approvals = 0;
const registry = new ToolRegistry(
  new PermissionManager(async () => {
    approvals++;
    return false;
  })
);
registry.register(runCommand);

// Safe commands run without asking; unsafe ones ask and can be denied.
const safe = await registry.execute(
  "run_command",
  '{"command":"git status"}'
);
assert.equal(safe.status, "success");
assert.equal(approvals, 0);

const unsafe = await registry.execute(
  "run_command",
  '{"command":"node --version"}'
);
assert.equal(unsafe.status, "rejected");
assert.equal(approvals, 1);

const piped = await registry.execute(
  "run_command",
  '{"command":"ls | wc"}'
);
assert.equal(piped.status, "error");

const ranged = await readFileTool("package.json", 2, 3);
assert.ok(ranged.startsWith("Lines 2-3 of"));
assert.ok(ranged.includes("2: "));

const turns = Array.from({ length: 6 }, (_, i) => [
  { role: "user" as const, content: `Question ${i} ${"x".repeat(300)}` },
  { role: "assistant" as const, content: `Answer ${i} ${"y".repeat(300)}` },
]);
const ctx = selectContext({
  systemPrompt: "s",
  completedTurns: turns,
  activeTurn: [{ role: "user", content: "now" }],
  tools: [],
  maxChars: 2_600,
});
assert.ok(ctx.stats.omittedTurns > 0);
assert.ok(
  JSON.stringify(ctx.messages).includes("Earlier conversation")
);
assert.ok(ctx.stats.estimatedContextChars <= 2_600);

const session = new AgentSession("test");
assert.equal(session.getMode(), "build");
assert.ok(session.getToolNames().includes("edit_file"));
session.setMode("plan");
const planTools = session.getToolNames();
assert.ok(planTools.includes("read_file"));
assert.ok(!planTools.includes("edit_file"));
assert.ok(!planTools.includes("run_command"));
assert.equal(session.getPlan(), null);

const big = Array.from({ length: 4 }, (_, i) => [
  {
    role: "assistant" as const,
    content: null,
    tool_calls: [
      {
        id: `c${i}`,
        type: "function" as const,
        function: { name: "read_file", arguments: "{}" },
      },
    ],
  },
  {
    role: "tool" as const,
    tool_call_id: `c${i}`,
    content: JSON.stringify({ status: "success", message: "z".repeat(3_000) }),
  },
]).flat();
const compacted = selectContext({
  systemPrompt: "s",
  completedTurns: [],
  activeTurn: [{ role: "user", content: "go" }, ...big],
  tools: [],
  maxChars: 6_000,
});
assert.ok(compacted.stats.estimatedContextChars <= 6_000);
assert.ok(JSON.stringify(compacted.messages).includes("trimmed"));

const loaded = loadInstructions(process.cwd(), "/nonexistent-home");
assert.deepEqual(loaded.sources, [".github/copilot-instructions.md"]);
assert.ok(loaded.text.includes("Project instructions"));

const initPrompt = await buildInitPrompt();
assert.ok(initPrompt.includes("create_file"));
assert.ok(initPrompt.includes("package.json (summary)"));
assert.ok(!initPrompt.includes("node_modules/"));
assert.ok(initPrompt.length < 9_000);

console.log("All run_command/context tests passed!");
