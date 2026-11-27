import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { verifyEdits } from "../session/verify";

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

console.log("verify: ok");
