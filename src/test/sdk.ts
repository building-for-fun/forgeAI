import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { limits } from "../session/limits";
import { runForge } from "../sdk";

process.env.FORGE_HOME = mkdtempSync(join(tmpdir(), "forge-sdk-home-"));
const before = process.cwd();
const maxBefore = limits.maxIterations;

await assert.rejects(
  runForge({ prompt: "x", cwd: join(tmpdir(), "does-not-exist-forge") }),
  /not a directory/
);
await assert.rejects(runForge({ prompt: "x", maxTurns: 0 }), /positive integer/);

// Exercise cleanup after runForge has actually switched the process cwd.
// The invalid maxTurns value fails inside the try/finally after chdir().
const validCwd = mkdtempSync(join(tmpdir(), "forge-sdk-cwd-"));
try {
  await assert.rejects(
    runForge({ prompt: "x", cwd: validCwd, maxTurns: 0 }),
    /positive integer/
  );
  assert.equal(process.cwd(), before);
} finally {
  rmSync(validCwd, { recursive: true, force: true });
}
await assert.rejects(runForge({ prompt: "x", resume: true }), /No saved session/);
await assert.rejects(runForge({ prompt: "x", resume: "nope1234" }), /No saved session "nope1234"/);

// Failed runs must not leak cwd or iteration limits.
assert.equal(process.cwd(), before);
assert.equal(limits.maxIterations, maxBefore);

console.log("sdk: ok");
