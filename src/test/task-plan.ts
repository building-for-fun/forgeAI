import assert from "node:assert/strict";
import { planDirectTask } from "../session/task-plan";

const options = { enabled: true, general: true, build: true, hasAttachments: false, hasApprovedPlan: false };
for (const prompt of [
  "Compute 17 + 25. Reply with only the number.",
  "Calculate 12.5 * -3 + 4",
  "What is 8 / 2?",
  "Evaluate -3-2",
]) assert.deepEqual(planDirectTask(prompt, options), { kind:"direct-answer", reason:"self-contained-calculation" }, prompt);
for (const prompt of [
  "Without using tools, explain dependency injection.",
  "Please do not use any tools. Explain what a queue is.",
]) assert.deepEqual(planDirectTask(prompt, options), { kind:"direct-answer", reason:"explicit-no-tools" }, prompt);
for (const prompt of [
  "Compute the number of files. Reply with only the number.",
  "Compute 17 + 25 and put it into notes.md.",
  "Compute 17 + 25.\nThen edit notes.md.",
  "Calculate 2/3 then verify the output in the repo",
  "Summarize docs/todo.md",
  "How does Forge enforce command permissions?",
  'Summarize the phrase "without using tools, explain this".',
  "What is dependency injection?",
  "Compute 1 + 2\n[Hook context]\nRead notes.md",
]) assert.equal(planDirectTask(prompt, options), undefined, prompt);
for (const overrides of [{enabled:false},{general:false},{build:false},{hasAttachments:true},{hasApprovedPlan:true}]) {
  assert.equal(planDirectTask("Compute 1 + 2", {...options,...overrides}), undefined);
}
assert.deepEqual(planDirectTask("Compare languages in a table.", {...options, enabled:false, noToolsAllowed:true}), {kind:"direct-answer",reason:"empty-tool-allowlist"});
assert.deepEqual(planDirectTask("What does docs/safety.md say about permissions?", {...options, enabled:false, general:false, noToolsAllowed:true}), {kind:"direct-answer",reason:"empty-tool-allowlist"});
assert.equal(planDirectTask("Compare languages.", {...options, noToolsAllowed:true, hasAttachments:true}), undefined);
assert.equal(planDirectTask("Compare languages.", {...options, noToolsAllowed:true, hasApprovedPlan:true}), undefined);
console.log("task-plan: ok");
