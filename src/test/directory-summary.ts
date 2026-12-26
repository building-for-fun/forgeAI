import assert from "node:assert/strict";
import { gatherDirectorySummary, isDirectorySummaryRequest } from "../session/directory-summary";

assert.equal(isDirectorySummaryRequest("Summarize the notes in this directory"), true);
assert.equal(isDirectorySummaryRequest("Please summarise notes in the current folder."), true);
assert.equal(isDirectorySummaryRequest("Do not summarize the notes in this directory"), false);
assert.equal(isDirectorySummaryRequest("How do I summarize the notes in this directory?"), false);
assert.equal(isDirectorySummaryRequest("Summarize this README"), false);

const calls: string[] = [];
const summary = await gatherDirectorySummary(async (name, args) => {
  calls.push(name);
  if (name === "list_files") {
    assert.deepEqual(args, { directory: "." });
    return { status: "success", message: JSON.stringify({
      files: ["src/index.ts", ".env", "AGENTS.md", "docs/notes.md", "notes.txt", "Readme.md"],
      truncated: false,
    }) };
  }
  assert.ok(args.path === "notes.txt" || args.path === "docs/notes.md");
  assert.equal(args.startLine, 1);
  assert.equal(args.endLine, 60);
  return { status: "success", message: "actual notes" };
});
assert.deepEqual(calls, ["list_files", "read_file", "read_file"]);
assert.deepEqual(summary.files, ["notes.txt", "docs/notes.md"]);
assert.match(summary.instruction, /Successfully read: notes.txt, docs\/notes.md/);

let deniedCalls = 0;
const denied = await gatherDirectorySummary(async (name) => {
  deniedCalls++;
  if (name === "list_files") return {
    status: "success", message: '{"files":["notes.txt","notes2.txt"],"truncated":false}',
  };
  return { status: "rejected", message: "Denied" };
});
assert.equal(deniedCalls, 2);
assert.ok(denied.error);
const empty = await gatherDirectorySummary(async () => ({
  status: "success", message: '{"files":[".env","AGENTS.md","main.ts"],"truncated":false}',
}));
assert.match(empty.error ?? "", /No readable text notes/);
const fallback = await gatherDirectorySummary(async (name) => name === "list_files"
  ? { status: "success", message: '{"files":["README.md","docs/guide.md"],"truncated":false}' }
  : { status: "success", message: "documentation" });
assert.match(fallback.instruction, /fallback text documents/);

console.log("directory-summary: ok");
