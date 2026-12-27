import assert from "node:assert/strict";
import { formatEvidence, openChecklist } from "../session/evidence";
import { verifyChecklistResponse } from "../session/response-verification";
import type { Message } from "../session/context";

const source = "# P1\n- [ ] Improve context\n- [x] Already shipped\n- [ ] Add tests\n# P2\n- [ ] Document CLI";
const path = "docs/todo.md";
const expectation = { sourcePath: path, toolCallId: "source_0", items: openChecklist(source) };
const evidence = formatEvidence("read_file", JSON.stringify({ path }),
  { status: "success", message: source }, 2000, true, true);
const message = (content: object): Message => ({
  role: "tool", tool_call_id: expectation.toolCallId, content: JSON.stringify(content),
});
const full = [message(evidence)];
const complete = "1. [L2] Improve context\n2. [L4] Add tests\n3. [L6] Document CLI";
const verify = (answer: string, messages = full, reason: string | null = "stop") =>
  verifyChecklistResponse(expectation, messages, answer, reason);
const passed = verify(complete);
assert.equal(passed.status, "passed");
assert.equal(passed.coveredItems, 3);
assert.equal(passed.coverageScore, 1);
assert.equal(passed.semanticValidation, false);
assert.deepEqual(passed.missingRefs, []);

const missing = verify("1. [L2] Improve context");
assert.equal(missing.status, "incomplete");
assert.equal(missing.coverageScore, 1 / 3);
assert.deepEqual(missing.missingRefs, ["L4", "L6"]);

const invalid = verify(complete + "\n4. [L3] Already shipped\n5. [L2] Duplicate\n6. Invent an action");
assert.equal(invalid.status, "incomplete");
assert.deepEqual(invalid.unknownRefs, ["L3"]);
assert.deepEqual(invalid.duplicateRefs, ["L2"]);
assert.equal(invalid.unreferencedActions, 1);

assert.equal(verify("1. [L2]\n2. [L4][L6] Combined").malformedActions, 2);
assert.equal(verify("1. [L6] Document CLI\n2. [L2] Improve context\n3. [L4] Add tests").outOfOrder, true);
assert.equal(verify(complete, full, "length").status, "incomplete");
assert.equal(verify(complete, full, null).providerStopped, false);

const clipped = [message({ ...evidence, message: evidence.message.split("\n").slice(0, 2).join("\n") })];
const partial = verify(complete, clipped);
assert.equal(partial.selectedItems, 1);
assert.deepEqual(partial.omittedSourceRefs, ["L4", "L6"]);
assert.deepEqual(partial.unselectedRefs, ["L4", "L6"]);
assert.deepEqual(partial.unknownRefs, []);
assert.equal(partial.status, "incomplete");
assert.equal(verify(complete, []).selectedItems, 0);
assert.equal(verify(complete, [{ ...full[0], tool_call_id: "old_source" } as Message]).selectedItems, 0);

// Full citations do not imply semantic accuracy. The report intentionally
// does not claim the actions are factual or supported beyond their references.
const unrelated = verify("1. [L2] Unrelated\n2. [L4] Unrelated\n3. [L6] Unrelated");
assert.equal(unrelated.semanticValidation, false);
assert.equal(unrelated.coverageScore, 1);
assert.equal(unrelated.status, "incomplete");
assert.deepEqual(unrelated.noLexicalOverlapRefs, ["L2", "L4", "L6"]);
console.log("response-verification: ok");
