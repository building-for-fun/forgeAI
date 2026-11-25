import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { PermissionManager } from "../permissions/manager";
import { ToolRegistry } from "../tools/registry";
import { bgOutput, bgStart, bgStop } from "../tools/shell/background.tool";

const script = join(mkdtempSync(join(tmpdir(), "forge-bg-")), "tick.mjs");
writeFileSync(
  script,
  `console.log("ready"); let n = 0; setInterval(() => console.log("tick " + ++n), 50);`
);

let approvals = 0;
const registry = new ToolRegistry(
  new PermissionManager(async ({ preview }) => {
    approvals++;
    assert.ok(preview.includes("Start background process"));
    return approvals !== 1;
  })
);
[bgStart, bgOutput, bgStop].forEach((t) => registry.register(t));

const cmd = JSON.stringify({ command: `${process.execPath} ${script}` });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Denied start must not spawn anything.
assert.equal((await registry.execute("bg_start", cmd)).status, "rejected");
assert.match((await registry.execute("bg_output", "{}")).message, /No background/);

const started = await registry.execute("bg_start", cmd);
assert.equal(started.status, "success", started.message);

await sleep(400);
const first = await registry.execute("bg_output", JSON.stringify({ id: 1 }));
assert.match(first.message, /running/);
assert.match(first.message, /ready/);

// A second read only returns new output.
await sleep(200);
const second = await registry.execute("bg_output", JSON.stringify({ id: 1 }));
assert.ok(!second.message.includes("ready"));
assert.match(second.message, /tick/);
assert.match((await registry.execute("bg_output", JSON.stringify({ id: 1, all: true }))).message, /ready/);

assert.equal((await registry.execute("bg_output", JSON.stringify({ id: 99 }))).status, "error");
assert.equal((await registry.execute("bg_start", JSON.stringify({ command: "a | b" }))).status, "error");

// Stopping needs no approval prompt and ends the process.
const before = approvals;
assert.equal((await registry.execute("bg_stop", JSON.stringify({ id: 1 }))).status, "success");
assert.equal(approvals, before);
await sleep(300);
assert.match((await registry.execute("bg_output", "{}")).message, /\[1\] (stopped|exited)/);

console.log("background: ok");
