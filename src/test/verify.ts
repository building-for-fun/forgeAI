import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { detectTestCommand, tailLines, verifyEdits, verifyTests } from "../session/verify";

const dir = mkdtempSync(join(tmpdir(), "forge-verify-"));

// No supported project: nothing to report.
assert.equal(await verifyEdits(dir), null);

writeFileSync(
  join(dir, "tsconfig.json"),
  '{"compilerOptions":{"strict":true,"noEmit":true},"include":["*.ts"]}'
);
writeFileSync(join(dir, "x.ts"), 'const n: number = "s";\nexport default n;\n');

// tsc isn't installed in the temp dir, so only assert it never throws
// and that a reported problem is phrased as feedback.
const bad = await verifyEdits(dir);
assert.ok(bad === null || bad.includes("Automatic check"));

// Test command detection.
const proj = mkdtempSync(join(tmpdir(), "forge-verify-tests-"));
assert.equal(detectTestCommand(proj), null);
writeFileSync(join(proj, "package.json"), '{"scripts":{"test":"echo \\"Error: no test specified\\" && exit 1"}}');
assert.equal(detectTestCommand(proj), null);
writeFileSync(join(proj, "package.json"), '{"scripts":{"test":"node t.mjs"}}');
assert.deepEqual(detectTestCommand(proj), { cmd: "npm", args: ["test", "--silent"] });

// Passing tests give no feedback; failing tests report the output.
writeFileSync(join(proj, "t.mjs"), "process.exit(0);");
assert.equal(await verifyTests(proj), null);
writeFileSync(join(proj, "t.mjs"), 'console.error("boom: expected 3");process.exit(1);');
const failed = await verifyTests(proj);
assert.ok(failed?.includes("boom: expected 3") && failed.includes("npm test"));

assert.ok(tailLines(Array.from({ length: 100 }, (_, i) => `l${i}`).join("\n"), 5).includes("l99"));

console.log("verify: ok");
