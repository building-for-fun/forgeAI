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

assert.deepEqual(routeIntent("Read docs/safety.md and explain how Forge enforces command permissions. Provide three bullet points with source references.",true), {
  kind:"source-analysis",sources:["docs/safety.md"],focus:"question",query:"how Forge enforces command permissions",
});
assert.deepEqual(routeIntent("Compare docs/safety.md and docs/headless.md. Explain how permissions differ between interactive and headless execution. Present your findings in a concise table with source references.",true), {
  kind:"source-analysis",sources:["docs/safety.md","docs/headless.md"],focus:"question",query:"how permissions differ between interactive and headless execution",
});
assert.equal(routeIntent("How does Forge manage conversation history and session persistence? Find the relevant project documentation and answer in under 100 words.",true).kind,"project-question");
assert.equal(routeIntent("Does Forge support distributed GPU inference using Kubernetes? Find supporting evidence in this repository. If no evidence exists, say so explicitly.",true).kind,"project-question");
for(const prompt of [
  "Read docs/safety.md and explain how permissions work and edit the file.",
  "Read ../safety.md and explain how permissions work. Provide three bullet points with source references.",
  "Compare docs/a.md and docs/b.md. Explain how to deploy and then run the installer.",
  "How does Forge work? Find supporting evidence in this repository. Then edit docs/safety.md.",
]) assert.equal(routeIntent(prompt,true).kind,"agent",prompt);

assert.deepEqual(routeIntent("Using docs/safety.md, what happens to a command if no working sandbox exists with FORGE_SANDBOX_REQUIRED=1, versus when it is unset?",true), {
  kind:"source-analysis",sources:["docs/safety.md"],focus:"question",query:"what happens to a command if no working sandbox exists with FORGE_SANDBOX_REQUIRED=1, versus when it is unset",
});
assert.deepEqual(routeIntent("What three --output-format values does docs/headless.md document?",true), {
  kind:"source-analysis",sources:["docs/headless.md"],focus:"question",query:"What three --output-format values",
});
assert.deepEqual(routeIntent("Compare notes/draft.md with notes/confirmed.md. Identify the changed venue, capacity and opening time, and which plan is current.",true), {
  kind:"source-analysis",sources:["notes/draft.md","notes/confirmed.md"],focus:"document",
});
assert.deepEqual(routeIntent("What three --output-format values does docs/headless.md document?"),{kind:"agent"});
for (const prompt of [
  "Using ../notes.md, what is retention?",
  "What values does ../notes.md document?",
  "Compare a.md with b.md. Identify the changes. Then edit b.md.",
  "Compare a.md with b.md. Delete b.md.",
  "Compare a.md with b.md. Identify differences and edit b",
  "Using docs/safety.md, run the installer.",
]) assert.deepEqual(routeIntent(prompt,true),{kind:"agent"},prompt);
