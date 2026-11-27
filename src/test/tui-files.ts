import assert from "node:assert/strict";

import {
  activeMention,
  completeMention,
  expandMentions,
  extractMentions,
  findFiles,
  listProjectFiles,
} from "../tui/files";
import { PromptHistory } from "../tui/history";
import { lastCodeBlock } from "../tui/clipboard";
import { renderContextMeter } from "../tui/context-meter";

const files = [
  "src/tui/app.ts",
  "src/tui/approval.ts",
  "src/agent.ts",
  "package.json",
];

assert.equal(findFiles("app", files)[0], "src/tui/app.ts");
assert.equal(findFiles("zzq", files).length, 0);
assert.equal(findFiles("pack", files)[0], "package.json");

// Recently changed files come first when nothing is typed, and break ties.
assert.deepEqual(findFiles("", files, 2, ["package.json", "gone.ts"]), ["package.json", "src/tui/app.ts"]);
assert.equal(findFiles("a", files, 1)[0] !== "package.json", true);
assert.equal(findFiles("a", files, 1, ["package.json"])[0], "package.json");

assert.deepEqual(activeMention("look at @src/ag"), {
  query: "src/ag",
  start: 8,
});
assert.equal(activeMention("no mention here"), null);
assert.equal(activeMention("done @src/agent.ts "), null);
assert.equal(
  completeMention("look at @src/ag", "src/agent.ts"),
  "look at @src/agent.ts "
);

const known = new Set(files);

assert.deepEqual(
  extractMentions("see @package.json, @nope.ts and @package.json", known),
  ["package.json"]
);

const listed = await listProjectFiles();
assert.ok(listed.includes("package.json"));
assert.ok(!listed.some((f) => f.startsWith("node_modules/")));
assert.ok(!listed.some((f) => f.startsWith(".env")));

const expanded = await expandMentions(
  "explain @package.json",
  new Set(listed)
);
assert.equal(expanded.attachments[0].path, "package.json");
assert.ok(expanded.prompt.includes('<file path="package.json">'));

const withUrl = await expandMentions(
  "read @https://example.com/docs. and @https://b.dev/x",
  new Set(),
  process.cwd(),
  async (url) => `page for ${url}`
);
assert.deepEqual(
  withUrl.attachments.map((a) => a.path),
  ["https://example.com/docs", "https://b.dev/x"]
);
assert.ok(withUrl.prompt.includes('<url href="https://example.com/docs">'));

const history = new PromptHistory();
history.push("one");
history.push("two");
assert.equal(history.previous("draft"), "two");
assert.equal(history.previous("draft"), "one");
assert.equal(history.previous("draft"), null);
assert.equal(history.next(), "two");
assert.equal(history.next(), "draft");
assert.equal(history.next(), null);

const stats = {
  completedTurns: 0,
  retainedTurns: 0,
  omittedTurns: 0,
  estimatedContextChars: 4_500,
  contextBudgetChars: 9_000,
};
assert.equal(renderContextMeter(stats), "▰▰▰▰▰▱▱▱▱▱ 50% context");
assert.ok(
  renderContextMeter({ ...stats, estimatedContextChars: 99_000 }).includes("100%")
);

assert.equal(
  lastCodeBlock("a\n```ts\none\n```\nb\n```\ntwo\nlines\n```\n"),
  "two\nlines"
);
assert.equal(lastCodeBlock("no code"), null);

const { recentFiles } = await import("../tui/files");
const recent = await recentFiles();
assert.ok(Array.isArray(recent) && !recent.some((f) => f.startsWith(".env")));

console.log("All TUI file/history tests passed!");
