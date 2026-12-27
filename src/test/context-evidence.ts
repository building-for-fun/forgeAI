import assert from "node:assert/strict";
import { formatEvidence, openChecklist, traceContext, trimToolEvidence } from "../session/evidence";
import { selectContext, type Message } from "../session/context";

const markdown = "# P1\n- [x] Complete\n- [ ] First task\n" +
  "A lengthy detail. ".repeat(400) + "\n# P2\n- [ ] Later task\n" +
  "\x60\x60\x60md\n- [ ] Not an actual task\n\x60\x60\x60\n# P6\n- [ ] Last task";
assert.equal(openChecklist(markdown).length, 3);
const formatted = formatEvidence("read_file", '{"path":"docs/todo.md"}',
  { status: "success", message: markdown }, 1500, true);
assert.equal(formatted.evidence.representation, "checklist-index");
assert.deepEqual(formatted.evidence.checklist, { open: 3, included: 3 });
assert.match(formatted.message, /Later task/);
assert.match(formatted.message, /Last task/);
assert.equal(formatted.evidence.truncated, true);
assert.ok(formatted.message.length <= 1500);

const listing = formatEvidence("list_files", '{"directory":"."}', {
  status: "success", message: JSON.stringify({ directory: ".", files: Array.from({ length: 50 }, (_, i) => "file-" + i + ".txt"), truncated: false }),
}, 240, true);
const list = JSON.parse(listing.message);
assert.equal(list.truncated, true);
assert.equal(list.returnedCount, 50);
assert.equal(list.includedCount, list.files.length);
assert.ok(listing.message.length <= 240);

const failure = trimToolEvidence(JSON.stringify({
  status: "rejected", message: "not allowed ".repeat(100),
}), 80);
assert.equal(JSON.parse(failure).status, "rejected");
assert.equal(JSON.parse(failure).evidence.contextTrimmed, true);

const turn: Message[] = [
  { role: "user", content: "make a plan" },
  { role: "assistant", content: null, tool_calls: [{
    id: "read", type: "function", function: { name: "read_file", arguments: '{"path":"docs/todo.md"}' },
  }] },
  { role: "tool", tool_call_id: "read", content: JSON.stringify(formatted) },
];
const ctx = selectContext({ systemPrompt: "test", completedTurns: [], activeTurn: turn, tools: [], maxChars: 5000 });
const trace = traceContext(1, false, ctx.stats, ctx.activeMessages, [], turn);
assert.equal(trace.toolResults[0].name, "read_file");
assert.deepEqual(trace.toolResults[0].evidence?.checklist, { open: 3, included: 3 });
assert.doesNotMatch(JSON.stringify(trace), /First task|Later task|make a plan/);
assert.equal(traceContext(1, false, ctx.stats, [], [], turn).omittedActiveToolResults, 1);
console.log("context-evidence: ok");
