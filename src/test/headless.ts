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

console.log("headless: ok");
