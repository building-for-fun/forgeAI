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

const files = [
  "src/tui/app.ts",
  "src/tui/approval.ts",
  "src/agent.ts",
  "package.json",
];

assert.equal(findFiles("app", files)[0], "src/tui/app.ts");
assert.equal(findFiles("zzq", files).length, 0);
assert.equal(findFiles("pack", files)[0], "package.json");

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

const history = new PromptHistory();
history.push("one");
history.push("two");
assert.equal(history.previous("draft"), "two");
assert.equal(history.previous("draft"), "one");
assert.equal(history.previous("draft"), null);
assert.equal(history.next(), "two");
assert.equal(history.next(), "draft");
assert.equal(history.next(), null);

console.log("All TUI file/history tests passed!");
