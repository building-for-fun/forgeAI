import assert from "node:assert/strict";

import { parseArgs, UsageError } from "../headless";

const a = parseArgs(["fix", "the", "bug"]);
assert.equal(a.prompt, "fix the bug");
assert.equal(a.output, "text");
assert.equal(a.yes, false);

const b = parseArgs([
  "-p",
  "do it",
  "--output-format=json",
  "--yolo",
  "--plan",
  "--allowed-tools",
  "read_file, glob_files",
  "--model",
  "m",
]);
assert.equal(b.prompt, "do it");
assert.equal(b.output, "json");
assert.ok(b.yes && b.plan);
assert.deepEqual(b.allowedTools, ["read_file", "glob_files"]);
assert.equal(b.model, "m");

assert.throws(() => parseArgs(["--bogus"]), UsageError);
assert.throws(() => parseArgs(["--output-format", "xml"]), UsageError);
assert.throws(() => parseArgs(["--model"]), UsageError);

const c = parseArgs([
  "-c",
  "again",
  "--cwd",
  "/tmp",
  "--max-turns=3",
  "--append-system-prompt",
  "be brief",
]);
assert.equal(c.resume, true);
assert.equal(c.cwd, "/tmp");
assert.equal(c.maxTurns, 3);
assert.equal(c.appendSystemPrompt, "be brief");
assert.equal(c.prompt, "again");
assert.equal(parseArgs(["--resume", "ab12cd34", "x"]).resume, "ab12cd34");
assert.throws(() => parseArgs(["--max-turns", "0"]), UsageError);
assert.throws(() => parseArgs(["--max-turns", "abc"]), UsageError);

assert.equal(parseArgs(["-p","--output-format","stream-json","--approval-stream","review","--allowed-tools","read_file,edit_file"]).approvalStream,"review");
assert.throws(()=>parseArgs(["-p","--approval-stream","auto","--output-format","stream-json","--allowed-tools","run_command"]),UsageError);
assert.throws(()=>parseArgs(["-p","--approval-stream","review","--output-format","stream-json","--allowed-tools","edit_file","--yes"]),UsageError);
assert.throws(()=>parseArgs(["-p","--approval-stream","auto","--allowed-tools","edit_file"]),UsageError);
console.log("headless: ok");

assert.equal(parseArgs(["-p", "hello", "--trace-context"]).traceContext, true);
