import assert from "node:assert/strict";
import { extractTextToolCall } from "../session/text-tool-call";
import { budgetFromContext, parseModelParameters } from "../session/limits";
import { ToolRegistry } from "../tools/registry";

const names = ["read_file", "list_files"];

assert.deepEqual(
  extractTextToolCall('{"name":"read_file","arguments":{"path":"a"}}', names),
  { name: "read_file", arguments: '{"path":"a"}' }
);
assert.equal(
  extractTextToolCall(
    '```json\n{"name":"list_files","parameters":{}}\n```',
    names
  )?.name,
  "list_files"
);
assert.equal(
  extractTextToolCall('<tool_call>{"name":"read_file","arguments":{}}</tool_call>', names)?.name,
  "read_file"
);
assert.equal(extractTextToolCall('{"name":"rm","arguments":{}}', names), null);
assert.equal(extractTextToolCall("hello", names), null);

assert.deepEqual(parseModelParameters("num_ctx   8192\nnum_predict 512"), {
  numCtx: 8192,
  numPredict: 512,
});
assert.ok(budgetFromContext(8192).request > budgetFromContext(4096).request);
assert.ok(budgetFromContext(512).request >= 6000);

const result = await new ToolRegistry().execute("nope", "{}");
assert.match(JSON.stringify(result), /Unknown tool/);

import { THEMES, resolveThemeName } from "../tui/theme";
assert.equal(resolveThemeName("light"), "light");
assert.equal(resolveThemeName("nope"), "forest");
for (const t of Object.values(THEMES)) {
  assert.deepEqual(Object.keys(t).sort(), Object.keys(THEMES.forest).sort());
}

console.log("All reliability tests passed!");
