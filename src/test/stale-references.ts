import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { removedNames } from "../tools/filesystem/leftovers";

assert.deepEqual(
  removedNames([{ oldText: "function oldName()", newText: "function newName()" }], "function newName()"),
  ["oldName"]
);
// Plain words and names still present are ignored.
assert.deepEqual(removedNames([{ oldText: "return x", newText: "" }], ""), []);
assert.deepEqual(
  removedNames([{ oldText: "oldName()", newText: "newName()" }], "oldName()\nnewName()"),
  []
);

const dir = mkdtempSync(join(tmpdir(), "forge-stale-"));
writeFileSync(join(dir, "a.mjs"), "export function oldName() { return 1; }\n");
writeFileSync(join(dir, "b.mjs"), 'import { oldName } from "./a.mjs";\nconsole.log(oldName());\n');
process.chdir(dir);

const { prepareFileEdits } = await import("../tools/filesystem/edit-file");
const prepared = await prepareFileEdits({
  path: "a.mjs",
  edits: [{ oldText: "oldName", newText: "newName" }],
});
const result = await prepared.apply();

assert.equal(result.status, "success");
assert.match(result.message, /still used elsewhere/);
assert.match(result.message, /b\.mjs:1/);
assert.equal(readFileSync(join(dir, "a.mjs"), "utf8").includes("newName"), true);

// A complete rename produces no note.
const clean = await prepareFileEdits({
  path: "b.mjs",
  edits: [{ oldText: 'import { oldName } from "./a.mjs";\nconsole.log(oldName());', newText: 'import { newName } from "./a.mjs";\nconsole.log(newName());' }],
});
assert.doesNotMatch((await clean.apply()).message, /Note:/);

console.log("stale-references ok");
