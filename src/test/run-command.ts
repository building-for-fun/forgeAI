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
for (const ok of [
  "git blame src/agent.ts",
  "git ls-files",
  "git rev-parse HEAD",
  "git branch",
  "git branch -a",
  "git branch --show-current",
  "node --version",
]) {
  assert.ok(isSafeCommand(parseCommand(ok)), ok);
}
for (const bad of [
  "git branch -D main",
  "git branch newname",
  "git blame -O vim x",
  "git rev-parse --git-dir x --output=y",
  "node --version x",
  "node -e 1",
]) {
  assert.ok(!isSafeCommand(parseCommand(bad)), bad);
}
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
  '{"command":"node -e 1"}'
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

// A big file in create_file arguments plus a long /init prompt must
// not overflow the budget once the tool has run.
const afterCreate = selectContext({
  systemPrompt: "s",
  completedTurns: [],
  activeTurn: [
    { role: "user", content: "p".repeat(5_000) },
    {
      role: "assistant",
      content: "ok",
      tool_calls: [
        {
          id: "c",
          type: "function",
          function: {
            name: "create_file",
            arguments: JSON.stringify({ path: "AGENTS.md", content: "x".repeat(8_000) }),
          },
        },
      ],
    },
    { role: "tool", tool_call_id: "c", content: JSON.stringify({ status: "success", message: "done" }) },
  ],
  tools: [],
  maxChars: 4_000,
});
assert.ok(afterCreate.stats.estimatedContextChars <= 4_000);
assert.ok(JSON.stringify(afterCreate.messages).includes("AGENTS.md"));

// Many exchanges that stay big even after trimming are dropped oldest-first.
const exchanges = Array.from({ length: 30 }, (_, i) => [
  {
    role: "assistant" as const,
    content: "n".repeat(150),
    tool_calls: [
      {
        id: `e${i}`,
        type: "function" as const,
        function: { name: "read_file", arguments: JSON.stringify({ path: "a" }) },
      },
    ],
  },
  { role: "tool" as const, tool_call_id: `e${i}`, content: JSON.stringify({ status: "success", message: "ok" }) },
]).flat();
const dropped = selectContext({
  systemPrompt: "s",
  completedTurns: [],
  activeTurn: [{ role: "user", content: "go" }, ...exchanges],
  tools: [],
  maxChars: 3_000,
});
assert.ok(dropped.stats.estimatedContextChars <= 3_000);
assert.ok(JSON.stringify(dropped.messages).includes("e29"));

const loaded = loadInstructions(process.cwd(), "/nonexistent-home");
// The repo may already contain an AGENTS.md created by /init.
assert.equal(loaded.sources.length, 1);
assert.ok(loaded.text.includes("Project instructions"));

const initPrompt = await buildInitPrompt();
assert.ok(/create_file|edit_file/.test(initPrompt));
assert.ok(initPrompt.includes("package.json (summary)"));
assert.ok(!initPrompt.includes("node_modules/"));
assert.ok(initPrompt.length < 9_000);

console.log("All run_command/context tests passed!");
