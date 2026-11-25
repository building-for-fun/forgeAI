import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { PermissionManager } from "../permissions/manager";
import { ToolRegistry } from "../tools/registry";
import { multiEditFile } from "../tools/filesystem/multi-edit-file.tool";

const directory = `forge-multi-edit-test-${randomUUID()}`;
const absoluteFile = join(process.cwd(), directory, "sample.ts");
const path = `${directory}/sample.ts`;

await mkdir(join(process.cwd(), directory));

try {
  let approvals = 0;
  const registry = new ToolRegistry(
    new PermissionManager(async ({ preview }) => {
      approvals++;
      assert.ok(preview.includes("Proposed edits (2)"));
      return true;
    })
  );
  registry.register(multiEditFile);

  const run = (edits: unknown) =>
    registry.execute("multi_edit_file", JSON.stringify({ path, edits }));

  // Sequential edits: the second matches text produced by the first.
  await writeFile(absoluteFile, "const a = 1;\nconst b = 2;\n");
  const ok = await run([
    { oldText: "a = 1", newText: "a = 10" },
    { oldText: "a = 10;", newText: "a = 11;" },
  ]);
  assert.equal(ok.status, "success", ok.message);
  assert.equal(approvals, 1);
  assert.equal(await readFile(absoluteFile, "utf8"), "const a = 11;\nconst b = 2;\n");

  // A failing edit aborts the batch before approval and writes nothing.
  const before = await readFile(absoluteFile, "utf8");
  const bad = await run([
    { oldText: "b = 2", newText: "b = 3" },
    { oldText: "missing", newText: "x" },
  ]);
  assert.equal(bad.status, "error");
  assert.match(bad.message, /Edit 2: .*not found/);
  assert.equal(approvals, 1);
  assert.equal(await readFile(absoluteFile, "utf8"), before);

  // Ambiguity is checked against the already-edited content.
  await writeFile(absoluteFile, "x\n");
  const dup = await run([
    { oldText: "x", newText: "x x" },
    { oldText: "x", newText: "y" },
  ]);
  assert.equal(dup.status, "error");
  assert.match(dup.message, /more than once/);

  assert.equal((await run([])).status, "error");

  console.log("multi-edit-file: ok");
} finally {
  await rm(join(process.cwd(), directory), { recursive: true, force: true });
}
