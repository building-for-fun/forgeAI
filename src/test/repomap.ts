import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import { extractImports, extractSymbols, renderRepoMap, repoMapWorthwhile } from "../repomap";

assert.deepEqual(
  extractSymbols(
    "a.ts",
    "export function f(a = 1, b) {\n  const x = 1;\n}\nconst hidden = 2;\nexport const shown = 3;\nclass K {}\nexport function f(a = 1, b) {}\n"
  ),
  ["function f(a = 1, b)", "const shown", "class K"]
);
assert.deepEqual(extractSymbols("a.py", "def run(x):\n    pass\nclass A:\n  pass\n"), ["def run(x)", "class A"]);
assert.deepEqual(extractImports("src/a.ts", 'import { x } from "./b";\nimport y from "../c.js";'), [
  "src/b",
  "c.js",
]);

const dir = mkdtempSync(join(tmpdir(), "forge-map-"));
const put = (f: string, c: string) => {
  mkdirSync(dirname(join(dir, f)), { recursive: true });
  writeFileSync(join(dir, f), c);
};
put("src/core.ts", "export function core() {}\n");
put("src/a.ts", 'import { core } from "./core";\nexport function usesCore() {}\n');
put("src/b.ts", 'import { core } from "./core.js";\nexport function billing() {}\n');
put("node_modules/x/index.js", "export function ignored() {}\n");
put(".env.js", "export function secret() {}\n");

const map = renderRepoMap(dir, 2000);
assert.ok(map.startsWith("src/core.ts"), "most-imported file ranks first");
assert.ok(!map.includes("ignored") && !map.includes("secret"));

const focused = renderRepoMap(dir, 2000, { query: "billing" });
assert.ok(focused.startsWith("src/b.ts") && !focused.includes("src/a.ts"));

const tiny = renderRepoMap(dir, 60);
assert.ok(tiny.includes("more files") || tiny.split("\n").length < 6);

assert.equal(repoMapWorthwhile(dir), false);
for (let i = 0; i < 12; i++) put(`lib/m${i}.ts`, `export function f${i}() {}\n`);
assert.equal(repoMapWorthwhile(dir), true);

console.log("repomap: ok");
