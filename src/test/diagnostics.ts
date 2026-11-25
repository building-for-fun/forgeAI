import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { formatDiagnostics, parseDiagnostics, runDiagnostics } from "../tools/diagnostics/diagnostics";

const parsed = parseDiagnostics(
  [
    "src/a.ts(3,7): error TS2322: Type 'string' is not assignable to type 'number'.",
    "src/b.ts(10,1): error TS2304: Cannot find name 'x'.",
    "noise line",
    "./cmd/main.go:12:5: undefined: foo",
  ].join("\n")
);

assert.equal(parsed.length, 3);
assert.deepEqual(parsed[0], { file: "src/a.ts", line: 3, message: "TS2322 Type 'string' is not assignable to type 'number'." });
assert.equal(parsed[2].file, "./cmd/main.go");

assert.match(formatDiagnostics("tsc", parsed, "src/a.ts"), /1 problem/);
assert.match(formatDiagnostics("tsc", parsed, "lib"), /no problems in lib \(3 elsewhere/);
assert.match(formatDiagnostics("tsc", []), /no problems found/);

// Real tsc run against a temp project using this repo's compiler.
const dir = realpathSync(mkdtempSync(join(tmpdir(), "forge-diag-")));
mkdirSync(join(dir, "node_modules", ".bin"), { recursive: true });
symlinkSync(resolve("node_modules/.bin/tsc"), join(dir, "node_modules", ".bin", "tsc"));
writeFileSync(join(dir, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, noEmit: true }, include: ["*.ts"] }));
writeFileSync(join(dir, "good.ts"), "export const ok: number = 1;\n");

assert.match(await runDiagnostics(dir), /no problems found/);

writeFileSync(join(dir, "bad.ts"), "export const n: number = 'x';\n");

const report = await runDiagnostics(dir);
assert.match(report, /1 problem/);
assert.match(report, /bad\.ts:1 TS2322/);
assert.match(await runDiagnostics(dir, "good.ts"), /no problems in good\.ts \(1 elsewhere/);

console.log("diagnostics tests passed");
