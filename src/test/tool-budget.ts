import assert from "node:assert/strict";

import { fitTools } from "../session/tool-budget";

const tool = (name: string, size = 100) => ({
  type: "function" as const,
  function: { name, description: "x".repeat(size), parameters: { type: "object" as const } },
});

const all = [
  tool("read_file"),
  tool("git_commit"),
  tool("gh_view"),
  tool("bg_start"),
  tool("web_fetch"),
  tool("mcp__a__one"),
  tool("mcp__a__two"),
];
const full = JSON.stringify(all).length;

// Plenty of room: nothing is dropped.
assert.equal(fitTools(all, "hello", full).dropped.length, 0);

// Tight budget: unrelated optional groups go first, MCP tools stay.
const tight = fitTools(all, "fix the bug", Math.floor(full * 0.6));
assert.ok(!tight.tools.some((t) => t.type === "function" && /^(git_commit|gh_view)$/.test(t.function.name)));
assert.ok(tight.tools.some((t) => t.type === "function" && t.function.name === "mcp__a__one"));

// A prompt that mentions git keeps the git group.
const git = fitTools(all, "please commit this", Math.floor(full * 0.8));
assert.ok(git.tools.some((t) => t.type === "function" && t.function.name === "git_commit"));

// Still too big: MCP tools are dropped from the end, core tools survive.
const tiny = fitTools(all, "fix", 250);
assert.ok(tiny.tools.some((t) => t.type === "function" && t.function.name === "read_file"));
assert.ok(!tiny.tools.some((t) => t.type === "function" && t.function.name.startsWith("mcp__")));

console.log("tool-budget tests passed");
