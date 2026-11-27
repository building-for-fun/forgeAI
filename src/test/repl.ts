import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { colorDiff } from "../cli/repl";

// Without a terminal, diff text passes through unchanged.
assert.equal(colorDiff("+a\n-b\n c"), "+a\n-b\n c");

// Drive the real REPL with piped input (no model needed for commands).
const home = mkdtempSync(join(tmpdir(), "forge-repl-"));
const run = spawnSync(
  process.execPath,
  ["--import", import.meta.resolve("tsx"), join(import.meta.dirname, "../cli/repl.ts")],
  {
    input: "n\n/help\n/plan\n/status\n/nope\n/yolo\n/exit\n",
    encoding: "utf8",
    cwd: home,
    env: {
      ...process.env,
      FORGE_HOME: home,
      FORGE_AUDIT: "0",
      TSX_TSCONFIG_PATH: join(import.meta.dirname, "../../tsconfig.json"),
      LLM_BASE_URL: "http://127.0.0.1:1/v1",
    },
    timeout: 60_000,
  }
);

assert.equal(run.status, 0, run.stderr);
assert.match(run.stdout, /readline mode/);
assert.match(run.stdout, /Commands:/);
assert.match(run.stdout, /PLAN mode/);
assert.match(run.stdout, /Mode:\s+plan/);
assert.match(run.stdout, /Trust:\s+untrusted/);
assert.match(run.stdout, /Unknown command \/nope/);
assert.match(run.stdout, /needs a trusted project/);

console.log("repl ok");
