import assert from "node:assert/strict";
import { routeIntent } from "../session/intent";
import { formatEvidence } from "../session/evidence";

assert.deepEqual(routeIntent("Summarize the notes in this directory"), { kind: "directory-summary" });
assert.deepEqual(routeIntent("Summarize docs/notes.md"), { kind: "source-analysis", sources: ["docs/notes.md"], focus: "document" });
assert.deepEqual(routeIntent("Compare `Readme.md` with docs/comparison-and-roadmap.md"), {
  kind: "source-analysis", sources: ["Readme.md", "docs/comparison-and-roadmap.md"], focus: "document",
});
assert.deepEqual(routeIntent("Create an action plan based on docs/todo.md"), {
  kind: "source-analysis", sources: ["docs/todo.md"], focus: "action-plan",
});
assert.deepEqual(routeIntent("Read docs/todo.md and create an action plan using only its open checklist items. Do not investigate implementation files."), {
  kind: "source-analysis", sources: ["docs/todo.md"], focus: "checklist",
});
assert.deepEqual(routeIntent("What does docs/todo.md say about sandbox?"), {
  kind: "source-analysis", sources: ["docs/todo.md"], focus: "question", query: "sandbox",
});
assert.deepEqual(routeIntent("Using `docs/safety.md`, answer: How are command permissions enforced?"), {
  kind: "source-analysis", sources: ["docs/safety.md"], focus: "question", query: "How are command permissions enforced",
});
assert.deepEqual(routeIntent("How does Forge enforce command permissions?"), { kind: "project-question", query: "How does enforce command permissions" });
assert.deepEqual(routeIntent("What is dependency injection?"), { kind: "agent" });
for (const prompt of [
  "How does Forge enforce command permissions? Then edit it",
  "What does ../notes.md say about tokens?",
  "What does docs/todo.md say about sandbox? Then edit it",
  "Summarize docs/todo.md and then implement it",
  "Summarize docs/todo.md\nThen delete it",
  "Create an action plan based on project roadmap",
  "Summarize ../notes.md",
  "Summarize docs/../notes.md",
  "Summarize /tmp/notes.md",
  "Compare README.md with the project roadmap",
  "Edit docs/todo.md",
  "Summarize https://example.com/notes.md",
]) assert.deepEqual(routeIntent(prompt), { kind: "agent" }, prompt);

const evidence = formatEvidence("read_file", '{"path":"todo.md"}',
  { status: "success", message: "# P1\n- [x] completed\n- [ ] first\n# P2\n- [ ] second" }, 2000, true, true);
assert.equal(evidence.evidence.representation, "checklist-index");
assert.deepEqual(evidence.evidence.checklist, { open: 2, included: 2 });
assert.match(evidence.message, /L3 \[P1\]: first/);
assert.match(evidence.message, /L5 \[P2\]: second/);
assert.doesNotMatch(evidence.message, /completed/);
console.log("intent: ok");
