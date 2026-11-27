import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { buildGraphArgs, graphAvailable, runGraph } from "../graph";

assert.deepEqual(buildGraphArgs("query", "how does auth work"), ["query", "how does auth work", "--budget", "800"]);
assert.deepEqual(buildGraphArgs("query", "x", { budget: 300 }), ["query", "x", "--budget", "300"]);
assert.deepEqual(buildGraphArgs("explain", "Foo"), ["explain", "Foo"]);
assert.deepEqual(buildGraphArgs("path", "A", { to: "B" }), ["path", "A", "B"]);
assert.throws(() => buildGraphArgs("path", "A"));
assert.throws(() => buildGraphArgs("query", "--graph /etc/passwd"));
assert.throws(() => buildGraphArgs("path", "A", { to: "-B" }));
assert.throws(() => buildGraphArgs("explain", "  "));

const empty = mkdtempSync(join(tmpdir(), "forge-graph-"));
assert.equal(graphAvailable(empty), false);
await assert.rejects(runGraph(empty, "query", "x"), /No graph found/);

console.log("graph: ok");
