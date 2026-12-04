import assert from "node:assert/strict";

import { toolRegistry } from "../tools/index";
import { mapLimit } from "../tools/extensions/subagent";

// Concurrency is capped and result order is preserved.
let active = 0;
let peak = 0;
const out = await mapLimit([30, 5, 20, 1, 10], 2, async (ms, i) => {
  active++;
  peak = Math.max(peak, active);
  await new Promise((r) => setTimeout(r, ms));
  active--;
  return i;
});
assert.deepEqual(out, [0, 1, 2, 3, 4]);
assert.equal(peak, 2);

// Subagent tool sets are read-only; the parallel tool is not nested.
const { resolveAgentTools } = await import("../extensions/registry");
const names = toolRegistry.getNames();
const tools = resolveAgentTools(["bash", "edit"], names).filter((n) =>
  toolRegistry.isReadOnly(n)
);
assert.ok(tools.every((n) => toolRegistry.isReadOnly(n)));
assert.ok(!resolveAgentTools([], names).includes("run_agents"));
assert.ok(!resolveAgentTools(["run_agents"], names).includes("run_agents"));

// Unknown agents are reported before anything starts.
const { runAgents } = await import("../tools/extensions/run-agents.tool");
const bad = await runAgents.run({ tasks: [{ agent: "nope", task: "x" }] });
assert.equal(bad.status, "error");
assert.match(bad.message, /Unknown agent: nope/);

// The registry validates the batch size.
const none = await toolRegistry.execute("run_agents", JSON.stringify({ tasks: [] }));
assert.notEqual(none.status, "success");

// Concurrency fits free memory: 1 slot when tight, capped when plentiful.
const { fitParallel } = await import("../hardware");
const GiB = 1024 ** 3;
const shape = { modelBytes: 2.5 * GiB, kvBytesPerToken: 147456, maxContext: 262144 };
assert.equal(fitParallel({ usableBytes: 4 * GiB, description: "" }, shape, 16384, 4), 1);
assert.equal(fitParallel({ usableBytes: 32 * GiB, description: "" }, shape, 16384, 4), 4);
const mid = fitParallel({ usableBytes: 12 * GiB, description: "" }, shape, 16384, 4);
assert.ok(mid > 1 && mid < 4, String(mid));

console.log("parallel-agents ok");
